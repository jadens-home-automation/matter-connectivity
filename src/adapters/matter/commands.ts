import { ServerNode } from "@matter/main";
import { OnOffClient } from "@matter/main/behaviors/on-off";
import { parseDeviceId } from "./translate.js";

// Commands: the translator in the other direction. "Turn on matter:peer1:1" → house peer1, room 1,
// OnOff appliance, press the On button.

export type OnOffAction = "on" | "off" | "toggle";

/**
 * Presses the On, Off or Toggle button of a device's OnOff appliance.
 * Throws if the id isn't a known Matter device or the device can't be switched on/off.
 * (Step 6 Part 3 will turn these into proper error types and handle offline devices and timeouts.)
 */
export async function setOnOff(node: ServerNode, deviceId: string, action: OnOffAction): Promise<void> {
    // 1. Read the id backwards: "matter:peer1:1" → house "peer1", room 1.
    const address = parseDeviceId(deviceId);
    if (!address) throw new Error(`Unknown device: ${deviceId}`);

    // 2. Find the house. A plain string is matter.js's local id ("peer1").
    const peer = node.peers.get(address.peerId);
    if (!peer) throw new Error(`Unknown device: ${deviceId}`);

    // 3. Go to the room.
    if (!peer.endpoints.has(address.room)) throw new Error(`Unknown device: ${deviceId}`);
    const room = peer.endpoints.for(address.room);

    // 4. Check the room has a light switch before pressing anything.
    if (!room.behaviors.has(OnOffClient.id)) throw new Error(`Device ${deviceId} can't be switched on/off`);

    // 5. Press the button. matter.js sends an Invoke over the encrypted (CASE) session and waits for the reply.
    const buttons = room.commandsOf(OnOffClient);
    if (action === "on") await buttons.on();
    else if (action === "off") await buttons.off();
    else await buttons.toggle();
}
