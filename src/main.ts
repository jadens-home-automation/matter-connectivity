import { loadConfig } from "./config.js";
import { startController } from "./adapters/matter/controller.js";

const config = loadConfig();
const controller = await startController(config.dataDir);
console.log("ready");

let shuttingDown = false;
async function shutdown(signal: string) {
    if (shuttingDown) return; // a second Ctrl-C while closing does nothing
    shuttingDown = true;
    console.log(`${signal} received, shutting down...`);
    await controller.close();
    console.log("stopped");
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
