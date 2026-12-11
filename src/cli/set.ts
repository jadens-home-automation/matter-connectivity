// One-off command: switch a device on, off or toggle it.
// Usage: `npm run set -- matter:peer1:1 on|off|toggle`. Stop `npm run dev` first: both use the same data/ folder.
import { loadConfig } from "../config.js";
import { startController } from "../adapters/matter/controller.js";
import { setOnOff, type OnOffAction } from "../adapters/matter/commands.js";
import { waitForConnections } from "../adapters/matter/inspect.js";
import { DeviceError } from "../core/errors.js";

const ACTIONS: readonly OnOffAction[] = ["on", "off", "toggle"];
const CONNECT_TIMEOUT_MS = 15_000;

const [deviceId, action] = process.argv.slice(2);
if (!deviceId || !ACTIONS.includes(action as OnOffAction)) {
    console.error("Usage: npm run set -- <device-id> on|off|toggle   (see ids with `npm run devices`)");
    process.exit(1);
}

const controller = await startController(loadConfig().dataDir);
try {
    // Give devices a moment to reconnect after startup so the command doesn't race the reconnect.
    await waitForConnections(controller, CONNECT_TIMEOUT_MS);
    await setOnOff(controller, deviceId, action as OnOffAction);
    console.log(`OK: ${deviceId} → ${action}`);
} catch (error) {
    if (error instanceof DeviceError) {
        // Expected device problems: show the code (what the API will return later) and a readable message.
        console.error(`Command failed [${error.code}]: ${error.message}`);
    } else {
        // Anything else is a bug or something unexpected; show it fully.
        console.error("Unexpected error:", error);
    }
    process.exitCode = 1;
} finally {
    await controller.close();
}
