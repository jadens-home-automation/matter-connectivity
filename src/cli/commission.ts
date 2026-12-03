// One-off command: pair a device with the hub.
// Usage: open a pairing window first (Apple Home → device → "Turn On Pairing Mode"), then `npm run commission`.
// Stop `npm run dev` first: both use the same data/ folder and must not run at the same time.
import { createInterface } from "node:readline/promises";
import { loadConfig } from "../config.js";
import { startController } from "../adapters/matter/controller.js";
import { commissionDevice } from "../adapters/matter/commission.js";

/** Apple shows codes like "1234-567-8901"; matter.js wants just the digits. QR payloads ("MT:...") stay as-is. */
function normalizeCode(input: string): string {
    const code = input.trim();
    return code.startsWith("MT:") ? code : code.replace(/[\s-]/g, "");
}

// Ask for the code before starting the controller, so Ctrl-C here can't interrupt anything.
// Read from a prompt (not argv) so the code never lands in shell history.
const rl = createInterface({ input: process.stdin, output: process.stdout });
const pairingCode = normalizeCode(await rl.question("Pairing code: "));
rl.close();

if (pairingCode === "") {
    console.error("No code entered.");
    process.exit(1);
}

const controller = await startController(loadConfig().dataDir);
try {
    console.log("Commissioning... (this can take up to a minute)");
    const deviceId = await commissionDevice(controller, pairingCode);
    console.log(`Paired. Device id: ${deviceId}`);
} catch (error) {
    // Print only the message (not the whole error object with its details).
    console.error("Commissioning failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
} finally {
    // Always close, so storage is flushed and the next run starts cleanly.
    await controller.close();
}
