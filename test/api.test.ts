import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import WebSocket from "ws";
import { startApi, type Api } from "../src/api/server.js";
import type { Device, DeviceActions, OnOffAction } from "../src/core/devices.js";
import { CommissioningFailedError, DeviceNotFoundError, DeviceOfflineError } from "../src/core/errors.js";
import { DeviceStore } from "../src/core/state.js";

// The API against a fake hub: a real DeviceStore plus fake DeviceActions. No Matter involved at all.

const TOKEN = "test-token-0123456789abcdef0123456789abcdef";
const plug: Device = { id: "matter:peer1:1", name: "Plug", online: true, abilities: { onOff: { on: false } } };

describe("API", () => {
    const store = new DeviceStore();
    const calls: string[] = [];
    const actions: DeviceActions = {
        async setOnOff(id: string, action: OnOffAction) {
            calls.push(`${id} ${action}`);
            if (id === "matter:peer1:9") throw new DeviceOfflineError(id, 10_000);
            if (!store.get(id)) throw new DeviceNotFoundError(id);
        },
        async commission(code: string) {
            calls.push(`commission ${code}`);
            if (code === "bad") throw new CommissioningFailedError("window closed");
        },
    };
    let api: Api;

    before(async () => {
        store.sync("matter:", [plug]);
        api = await startApi({ host: "127.0.0.1", port: 0, token: TOKEN, store, actions });
    });
    after(() => api.close());

    const request = (path: string, init: RequestInit & { token?: string | null } = {}) => {
        const { token = TOKEN, ...rest } = init;
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (token !== null) headers.Authorization = `Bearer ${token}`;
        return fetch(api.url + path, { ...rest, headers });
    };

    it("rejects requests without or with a wrong token", async () => {
        assert.equal((await request("/devices", { token: null })).status, 401);
        assert.equal((await request("/devices", { token: "wrong" })).status, 401);
    });

    it("lists devices and gets one", async () => {
        const list = await request("/devices");
        assert.equal(list.status, 200);
        assert.deepEqual(await list.json(), [plug]);

        const one = await request("/devices/matter:peer1:1");
        assert.deepEqual(await one.json(), plug);

        const missing = await request("/devices/matter:peer1:5");
        assert.equal(missing.status, 404);
        assert.equal(((await missing.json()) as { error: { code: string } }).error.code, "not_found");
    });

    it("sends commands to the right device", async () => {
        const res = await request("/devices/matter:peer1:1/commands", {
            method: "POST",
            body: JSON.stringify({ onOff: "toggle" }),
        });
        assert.equal(res.status, 200);
        assert.ok(calls.includes("matter:peer1:1 toggle"));
    });

    it("validates command bodies", async () => {
        const badAction = await request("/devices/matter:peer1:1/commands", {
            method: "POST",
            body: JSON.stringify({ onOff: "dance" }),
        });
        assert.equal(badAction.status, 400);
        const badJson = await request("/devices/matter:peer1:1/commands", { method: "POST", body: "{oops" });
        assert.equal(badJson.status, 400);
        const tooLarge = await request("/devices/matter:peer1:1/commands", {
            method: "POST",
            body: JSON.stringify({ onOff: "on", padding: "x".repeat(20_000) }),
        });
        assert.equal(tooLarge.status, 413);
    });

    it("maps device errors to HTTP statuses", async () => {
        const offline = await request("/devices/matter:peer1:9/commands", {
            method: "POST",
            body: JSON.stringify({ onOff: "on" }),
        });
        assert.equal(offline.status, 504);
        assert.equal(((await offline.json()) as { error: { code: string } }).error.code, "offline");
    });

    it("pairs devices and reports pairing failures", async () => {
        const ok = await request("/commission", { method: "POST", body: JSON.stringify({ code: "good" }) });
        assert.equal(ok.status, 200);
        const bad = await request("/commission", { method: "POST", body: JSON.stringify({ code: "bad" }) });
        assert.equal(bad.status, 502);
        const missing = await request("/commission", { method: "POST", body: "{}" });
        assert.equal(missing.status, 400);
    });

    it("streams a snapshot, then live changes, over the WebSocket", async () => {
        const ws = new WebSocket(`${api.url.replace("http", "ws")}/events`, {
            headers: { Authorization: `Bearer ${TOKEN}` },
        });
        const messages: unknown[] = [];
        const gotTwo = new Promise<void>(resolve => {
            ws.on("message", data => {
                messages.push(JSON.parse(data.toString()));
                if (messages.length === 1) {
                    // after the snapshot, simulate the plug's physical button
                    store.sync("matter:", [{ ...plug, abilities: { onOff: { on: true } } }]);
                }
                if (messages.length === 2) resolve();
            });
        });
        await gotTwo;
        ws.close();

        assert.deepEqual(messages[0], { type: "snapshot", devices: [plug] });
        assert.deepEqual(messages[1], {
            type: "device",
            change: "updated",
            device: { ...plug, abilities: { onOff: { on: true } } },
        });
    });

    it("refuses WebSocket connections without the token", async () => {
        const ws = new WebSocket(`${api.url.replace("http", "ws")}/events`);
        const status = await new Promise<number>(resolve => {
            ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
            ws.on("error", () => resolve(-1));
        });
        assert.equal(status, 401);
    });
});
