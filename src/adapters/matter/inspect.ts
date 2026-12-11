import type { ServerNode } from "@matter/main";
import { BasicInformationClient } from "@matter/main/behaviors/basic-information";
import { OnOffClient } from "@matter/main/behaviors/on-off";

// Raw, Matter-flavored description of what the hub sees inside each paired device.
// Plain data only (no matter.js types), so callers outside this folder stay Matter-free.
// Step 5 Part 3 will translate this into the core `Device` model.

export interface RoomInfo {
    /** Endpoint number. 0 is the "paperwork" room every device has. */
    number: number;
    /** Ids of the clusters ("appliances") matter.js knows are in this room, e.g. "onOff". */
    clusters: string[];
    /** Value of the OnOff cluster's onOff attribute, if the room has one. */
    onOff?: boolean;
}

export interface PairedDeviceInfo {
    /** matter.js local id, e.g. "peer1". */
    id: string;
    name: string;
    connected: boolean;
    rooms: RoomInfo[];
}

/**
 * Waits until every paired device is connected, or until timeoutMs passes.
 * Right after startup, devices are still reconnecting; values seen before that come from the saved copy in data/.
 */
export async function waitForConnections(node: ServerNode, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (node.peers.commissioned.every(peer => peer.lifecycle.isConnected)) return;
        await new Promise(resolve => setTimeout(resolve, 250));
    }
}

export function inspectDevices(node: ServerNode): PairedDeviceInfo[] {
    return node.peers.commissioned.map(peer => {
        // Device info lives in room 0 (the root endpoint), which is the ClientNode itself.
        const info = peer.maybeStateOf(BasicInformationClient);
        const name = info?.nodeLabel || info?.productName || peer.id;

        const rooms = [...peer.endpoints].map(room => ({
            number: room.number,
            clusters: Object.keys(room.behaviors.supported),
            onOff: room.maybeStateOf(OnOffClient)?.onOff,
        }));

        return { id: peer.id, name, connected: peer.lifecycle.isConnected, rooms };
    });
}
