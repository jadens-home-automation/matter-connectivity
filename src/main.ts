import { loadConfig } from "./config.js";
import { startController } from "./adapters/matter/controller.js";
import { connectStore } from "./adapters/matter/live.js";
import { applySubscriptionSettings } from "./adapters/matter/subscriptions.js";
import type { Device } from "./core/devices.js";
import { DeviceStore, type DeviceChange } from "./core/state.js";

const config = loadConfig();

// The hub's whiteboard. Later the API (Step 8) will read it and forward its changes to the app and Atlas.
const store = new DeviceStore();
store.subscribe(printChange);

let stopListening: (() => void) | undefined;
const controller = await startController(config.dataDir, async node => {
    // Before the controller goes online: so no early report is missed, and so the first subscriptions already
    // use the faster keep-alive interval (quicker "offline" detection).
    stopListening = connectStore(node, store);
    await applySubscriptionSettings(node);
});
console.log("ready");

let shuttingDown = false;
async function shutdown(signal: string) {
    if (shuttingDown) return; // a second Ctrl-C while closing does nothing
    shuttingDown = true;
    console.log(`${signal} received, shutting down...`);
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
