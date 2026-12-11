import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import type { DeviceActions, OnOffAction } from "../core/devices.js";
import { DeviceError, type DeviceErrorCode } from "../core/errors.js";
import type { DeviceChange, DeviceStore } from "../core/state.js";
import { createLogger } from "../log.js";

const log = createLogger("api");

// The hub's front door: a local API for the app, Atlas and automations. Protocol-free (no Matter imports).
//
// REST (JSON, every request needs "Authorization: Bearer <token>"):
//   GET  /devices                    → all devices
//   GET  /devices/:id                → one device
//   POST /devices/:id/commands       → body { "onOff": "on" | "off" | "toggle" } → the updated device
//   POST /commission                 → body { "code": "<pairing code>" } → { "ok": true }
// WebSocket at /events (same Authorization header): first a { type: "snapshot", devices } message, then one
// { type: "device", change: "added" | "updated" | "removed", device } message per change.

export interface ApiOptions {
    host: string;
    port: number;
    token: string;
    store: DeviceStore;
    actions: DeviceActions;
}

export interface Api {
    /** The address actually listened on, e.g. "http://127.0.0.1:8787". */
    url: string;
    close(): Promise<void>;
}

/** Device problems → HTTP status. */
const STATUS_FOR: Record<DeviceErrorCode, number> = {
    not_found: 404,
    unsupported: 422, // the device exists but can't do that
    offline: 504, //     the device didn't answer in time
    rejected: 502, //    the device answered with an error
    commissioning_failed: 502,
};

const MAX_BODY_BYTES = 16 * 1024;
const ON_OFF_ACTIONS: readonly OnOffAction[] = ["on", "off", "toggle"];

/** A problem with the request itself (bad JSON, missing field...). */
class RequestError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
    ) {
        super(message);
    }
}

export async function startApi({ host, port, token, store, actions }: ApiOptions): Promise<Api> {
    const isAuthorized = makeTokenCheck(token);

    const server = createServer((req, res) => {
        handleRequest(req, res).catch(error => sendError(res, error));
    });

    async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
        if (!isAuthorized(req.headers.authorization)) {
            throw new RequestError(401, "unauthorized", "Missing or wrong API token");
        }

        const path = new URL(req.url ?? "/", "http://localhost").pathname;
        const segments = path.split("/").filter(Boolean).map(decodeURIComponent);

        if (req.method === "GET" && path === "/devices") {
            return sendJson(res, 200, store.all());
        }

        const id = segments[1];
        if (segments[0] === "devices" && id !== undefined) {

            if (req.method === "GET" && segments.length === 2) {
                const device = store.get(id);
                if (!device) throw new RequestError(404, "not_found", `No device with id "${id}"`);
                return sendJson(res, 200, device);
            }

            if (req.method === "POST" && segments.length === 3 && segments[2] === "commands") {
                const body = await readJson(req);
                const onOff = body.onOff;
                if (typeof onOff !== "string" || !ON_OFF_ACTIONS.includes(onOff as OnOffAction)) {
                    throw new RequestError(400, "bad_request", 'Body must be { "onOff": "on" | "off" | "toggle" }');
                }
                await actions.setOnOff(id, onOff as OnOffAction);
                // The device's own report updates the store a moment later; return what we know now.
                return sendJson(res, 200, store.get(id) ?? null);
            }
        }

        if (req.method === "POST" && path === "/commission") {
            const body = await readJson(req);
            if (typeof body.code !== "string" || body.code.trim() === "") {
                throw new RequestError(400, "bad_request", 'Body must be { "code": "<pairing code>" }');
            }
            await actions.commission(body.code); // never log the code
            return sendJson(res, 200, { ok: true });
        }

        throw new RequestError(404, "not_found", `No route for ${req.method} ${path}`);
    }

    // WebSocket: live device changes from the store.
    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_BODY_BYTES });

    server.on("upgrade", (req, socket, head) => {
        const path = new URL(req.url ?? "/", "http://localhost").pathname;
        if (path !== "/events" || !isAuthorized(req.headers.authorization)) {
            socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
            return;
        }
        wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
    });

    wss.on("connection", (ws: WebSocket) => {
        ws.send(JSON.stringify({ type: "snapshot", devices: store.all() }));
        const unsubscribe = store.subscribe((change: DeviceChange) => {
            // A client can disappear between a change and this send (closed tab, Wi-Fi drop): just skip it.
            if (ws.readyState !== ws.OPEN) return;
            ws.send(JSON.stringify({ type: "device", change: change.kind, device: change.device }));
        });
        ws.on("close", unsubscribe);
        ws.on("error", unsubscribe);
    });

    await new Promise<void>((resolveListen, rejectListen) => {
        server.once("error", rejectListen);
        server.listen(port, host, () => {
            server.off("error", rejectListen);
            resolveListen();
        });
    });

    // Report the port actually used (port 0 means "any free port", which the tests rely on).
    const address = server.address();
    const actualPort = typeof address === "object" && address ? address.port : port;

    return {
        url: `http://${host.includes(":") ? `[${host}]` : host}:${actualPort}`,
        close: () => closeAll(server, wss),
    };
}

/**
 * Compares tokens in constant time, so an attacker can't guess the token character by character from response
 * timing. Hashing first makes both sides the same length, which timingSafeEqual requires.
 */
function makeTokenCheck(token: string): (header: string | undefined) => boolean {
    const expected = createHash("sha256").update(token).digest();
    return header => {
        if (!header?.startsWith("Bearer ")) return false;
        const given = createHash("sha256").update(header.slice("Bearer ".length)).digest();
        return timingSafeEqual(given, expected);
    };
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > MAX_BODY_BYTES) throw new RequestError(413, "too_large", "Request body too large");
        chunks.push(chunk as Buffer);
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {
        throw new RequestError(400, "bad_request", "Body must be valid JSON");
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new RequestError(400, "bad_request", "Body must be a JSON object");
    }
    return parsed as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
}

function sendError(res: ServerResponse, error: unknown): void {
    if (error instanceof RequestError) {
        sendJson(res, error.status, { error: { code: error.code, message: error.message } });
    } else if (error instanceof DeviceError) {
        sendJson(res, STATUS_FOR[error.code], { error: { code: error.code, message: error.message } });
    } else {
        // Unexpected: log it here, but don't leak internals to the caller.
        log.error("unexpected error while handling a request", { error });
        sendJson(res, 500, { error: { code: "internal", message: "Internal error" } });
    }
}

async function closeAll(server: Server, wss: WebSocketServer): Promise<void> {
    for (const client of wss.clients) client.close(1001, "Hub shutting down");
    await new Promise<void>(done => wss.close(() => done()));
    server.closeAllConnections();
    await new Promise<void>(done => server.close(() => done()));
}
