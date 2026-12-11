import { apiTokenPath, loadApiToken, loadConfig } from "./config.js";
import { startController } from "./adapters/matter/controller.js";
import { commissionDevice } from "./adapters/matter/commission.js";
import { setOnOff } from "./adapters/matter/commands.js";
import { connectStore } from "./adapters/matter/live.js";
import { applySubscriptionSettings } from "./adapters/matter/subscriptions.js";
import { startApi, type Api } from "./api/server.js";
import type { Device, DeviceActions } from "./core/devices.js";
import { DeviceStore, type DeviceChange } from "./core/state.js";

const config = loadConfig();

// The hub's whiteboard. The API reads it and forwards its changes to the app and Atlas.
const store = new DeviceStore();
store.subscribe(printChange);

let stopListening: (() => void) | undefined;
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
        await commissionDevice(controller, code);
    },
};

let api: Api;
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
    stopListening?.();
    await controller.close();
    throw error;
}

console.log(`API listening on ${api.url}`);
if (process.env.HUB_API_TOKEN === undefined) {
    console.log(`API token: see ${apiTokenPath(config.dataDir)}`); // the token itself is never logged
}
console.log("ready");

let shuttingDown = false;
async function shutdown(signal: string) {
    if (shuttingDown) return; // a second Ctrl-C while closing does nothing
    shuttingDown = true;
    console.log(`${signal} received, shutting down...`);
    await api.close(); // stop taking requests first
    stopListening?.();
    await controller.close();
    console.log("stopped");
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

/** Prints one line per change, e.g. "[device] updated Mini Smart Wi-Fi Plug (matter:peer1:1): online, on → off". */
function printChange(change: DeviceChange): void {
    const { device } = change;
    const label = `${device.name} (${device.id})`;
    if (change.kind === "updated") {
        console.log(`[device] updated ${label}: ${describe(change.previous)} → ${describe(device)}`);
    } else {
        console.log(`[device] ${change.kind} ${label}: ${describe(device)}`);
    }
}

function describe(device: Device): string {
    const parts = [device.online ? "online" : "OFFLINE"];
    const { onOff, brightness, contact } = device.abilities;
    if (onOff) parts.push(onOff.on ? "on" : "off");
    if (brightness) parts.push(`${brightness.level}%`);
    if (contact) parts.push(contact.open ? "open" : "closed");
    return parts.join(", ");
}
