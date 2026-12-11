import { apiTokenPath, loadApiToken, loadConfig } from "./config.js";
import { startController } from "./adapters/matter/controller.js";
import { commissionDevice } from "./adapters/matter/commission.js";
import { setOnOff } from "./adapters/matter/commands.js";
import { connectStore } from "./adapters/matter/live.js";
import { applySubscriptionSettings } from "./adapters/matter/subscriptions.js";
import { startApi, type Api } from "./api/server.js";
import type { Device, DeviceActions } from "./core/devices.js";
import { DeviceStore, type DeviceChange } from "./core/state.js";
import { createLogger } from "./log.js";

const log = createLogger("hub");
const deviceLog = createLogger("devices");

/** If shutting down takes longer than this (e.g. a device hangs), exit anyway so systemd can restart us. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

const config = loadConfig();

// The hub's whiteboard. The API reads it and forwards its changes to the app and Atlas.
const store = new DeviceStore();
store.subscribe(logChange);

let stopListening: (() => void) | undefined;
let api: Api | undefined;

// Last-resort safety net: a bug anywhere (including inside a library callback) is logged, and the hub shuts down
// cleanly instead of continuing in an unknown state. On the Jetson, systemd then restarts it.
process.on("uncaughtException", error => {
    log.error("uncaught exception", { error });
    void shutdown("uncaughtException", 1);
});
process.on("unhandledRejection", reason => {
    log.error("unhandled promise rejection", { error: reason });
    void shutdown("unhandledRejection", 1);
});

const controller = await startController(config.dataDir, async node => {
    // Before the controller goes online: so no early report is missed, and so the first subscriptions already
    // use the faster keep-alive interval (quicker "offline" detection).
    stopListening = connectStore(node, store);
    await applySubscriptionSettings(node);
});

// What the API may do. Only Matter devices exist so far; later, pick the adapter by the id's prefix here.
const actions: DeviceActions = {
    setOnOff: (deviceId, action) => setOnOff(controller, deviceId, action),
    commission: async code => {
        const peerId = await commissionDevice(controller, code);
        log.info("device paired", { peer: peerId }); // the code itself is never logged
    },
};

try {
    api = await startApi({
        host: config.api.host,
        port: config.api.port,
        token: await loadApiToken(config.dataDir),
        store,
        actions,
    });
} catch (error) {
    // e.g. the port is already in use: don't leave the controller running half-started.
    log.error("could not start the API", { error });
    stopListening?.();
    await controller.close();
    process.exit(1);
}

log.info("API listening", { url: api.url });
if (process.env.HUB_API_TOKEN === undefined) {
    log.info("API token location", { file: apiTokenPath(config.dataDir) }); // the token itself is never logged
}
log.info("ready");

let shuttingDown = false;
async function shutdown(reason: string, exitCode = 0): Promise<void> {
    if (shuttingDown) return; // a second Ctrl-C (or a crash while closing) doesn't start a second shutdown
    shuttingDown = true;
    log.info("shutting down", { reason });

    const forceExit = setTimeout(() => {
        log.error("shutdown took too long, exiting anyway", { timeoutMs: SHUTDOWN_TIMEOUT_MS });
        process.exit(exitCode || 1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref(); // this timer alone must not keep the process alive

    try {
        await api?.close(); // stop taking requests first
        stopListening?.();
        await controller.close();
        log.info("stopped");
    } catch (error) {
        log.error("error during shutdown", { error });
        exitCode ||= 1;
    }
    clearTimeout(forceExit);
    process.exitCode = exitCode;
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM")); // what systemd sends on "stop"

/** One line per change, e.g. "INFO [devices] updated id=matter:peer1:1 name=... from=online, on to=online, off". */
function logChange(change: DeviceChange): void {
    const { device } = change;
    const fields = { id: device.id, name: device.name };
    if (change.kind === "updated") {
        deviceLog.info("updated", { ...fields, from: describe(change.previous), to: describe(device) });
    } else {
        deviceLog.info(change.kind, { ...fields, state: describe(device) });
    }
}

function describe(device: Device): string {
    const parts = [device.online ? "online" : "OFFLINE"];
    const { onOff, brightness, contact } = device.abilities;
    if (onOff) parts.push(onOff.on ? "on" : "off");
    if (brightness) parts.push(`${brightness.level}%`);
    if (contact) parts.push(contact.open ? "open" : "closed");
    if (device.unsupported) parts.push(`not supported yet: ${device.unsupported.join(" ")}`);
    return parts.join(", ");
}
