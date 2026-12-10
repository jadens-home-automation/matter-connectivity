// One-off command: print every paired device in the hub's own model, plus the raw Matter view with --raw.
// Usage: `npm run devices` (or `npm run devices -- --raw`). Stop `npm run dev` first: both use the same data/ folder.
import { loadConfig } from "../config.js";
import { startController } from "../adapters/matter/controller.js";
import { inspectDevices, waitForConnections } from "../adapters/matter/inspect.js";
import { toDevices } from "../adapters/matter/translate.js";

const showRaw = process.argv.includes("--raw");

// How long to wait for devices to reconnect before printing. Offline devices are still listed.
const CONNECT_TIMEOUT_MS = 15_000;

const controller = await startController(loadConfig().dataDir);
try {
    console.log("Waiting for devices to connect...");
    await waitForConnections(controller, CONNECT_TIMEOUT_MS);

    const paired = inspectDevices(controller);
    if (paired.length === 0) {
        console.log("No paired devices. Pair one with `npm run commission`.");
    }

    if (showRaw) {
        // Matter's view: houses → rooms → appliances.
        for (const node of paired) {
            const status = node.connected ? "connected" : "OFFLINE (values below may be out of date)";
            console.log(`\n${node.name} [${node.id}] ${status}`);
            for (const room of node.rooms) {
                const onOff = room.onOff === undefined ? "" : `  onOff = ${room.onOff}`;
                console.log(`  room ${room.number}: ${room.clusters.join(", ")}${onOff}`);
            }
        }
    }

    // The hub's own view: what the app and Atlas will see.
    console.log("\nDevices:");
    console.dir(toDevices(paired), { depth: null });
} finally {
    // Always close, so storage is flushed and the next run starts cleanly.
    await controller.close();
}
