import { Seconds, type ServerNode } from "@matter/main";
import { CommissioningFailedError } from "../../core/errors.js";

// How long to search the network for the device before giving up.
// Apple Home's pairing window stays open for a few minutes, so this fits inside it.
const DISCOVERY_TIMEOUT = Seconds(60);

/** Apple shows codes like "1234-567-8901"; matter.js wants just the digits. QR payloads ("MT:...") stay as-is. */
export function normalizePairingCode(input: string): string {
    const code = input.trim();
    return code.startsWith("MT:") ? code : code.replace(/[\s-]/g, "");
}

/**
 * Pairs a device whose commissioning window is already open (e.g. Apple Home "Turn On Pairing Mode").
 * Returns the hub's id for the new device. The pairing is stored, so it survives restarts.
 * Throws CommissioningFailedError if pairing doesn't work.
 *
 * Never log pairingCode: anyone holding it can pair with the device while the window is open.
 */
export async function commissionDevice(node: ServerNode, pairingCode: string): Promise<string> {
    try {
        const client = await node.peers.commission({
            pairingCode: normalizePairingCode(pairingCode),
            timeout: DISCOVERY_TIMEOUT,
        });

        // Return a plain string, not the ClientNode: Matter types stay inside adapters/matter/.
        return client.id;
    } catch (error) {
        // matter.js messages describe discovery/handshake problems; they don't include the code.
        throw new CommissioningFailedError(error instanceof Error ? error.message : String(error));
    }
}
