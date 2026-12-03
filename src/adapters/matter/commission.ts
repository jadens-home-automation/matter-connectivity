import { Seconds, ServerNode } from "@matter/main";

// How long to search the network for the device before giving up.
// Apple Home's pairing window stays open for a few minutes, so this fits inside it.
const DISCOVERY_TIMEOUT = Seconds(60);

/**
 * Pairs a device whose commissioning window is already open (e.g. Apple Home "Turn On Pairing Mode").
 * Returns the hub's id for the new device. The pairing is stored, so it survives restarts.
 *
 * Never log pairingCode: anyone holding it can pair with the device while the window is open.
 */
export async function commissionDevice(node: ServerNode, pairingCode: string): Promise<string> {
    const client = await node.peers.commission({
        pairingCode,
        timeout: DISCOVERY_TIMEOUT,
    });

    // Return a plain string, not the ClientNode: Matter types stay inside adapters/matter/.
    return client.id;
}
