import type { ServerNode } from "@matter/main";
import { OnOffClient } from "@matter/main/behaviors/on-off";
import { StatusResponseError } from "@matter/main/types";
import {
    CommandRejectedError,
    DeviceNotFoundError,
    DeviceOfflineError,
    UnsupportedAbilityError,
} from "../../core/errors.js";
import type { OnOffAction } from "../../core/devices.js";
import { parseDeviceId } from "./translate.js";

// Commands: the translator in the other direction. "Turn on matter:peer1:1" → house peer1, room 1,
// OnOff appliance, press the On button. Matter's own errors never leave this file: they become core DeviceErrors.

export type { OnOffAction };

/**
 * How long to wait for a device to confirm a command. matter.js on its own keeps retrying an unreachable device
 * for much longer; a person tapping a button (or Atlas) needs a clear answer sooner.
 */
export const COMMAND_TIMEOUT_MS = 10_000;

/**
 * Presses the On, Off or Toggle button of a device's OnOff appliance.
 * Throws DeviceNotFoundError, UnsupportedAbilityError, DeviceOfflineError or CommandRejectedError.
 */
export async function setOnOff(
    node: ServerNode,
    deviceId: string,
    action: OnOffAction,
    timeoutMs = COMMAND_TIMEOUT_MS,
): Promise<void> {
    // 1. Read the id backwards: "matter:peer1:1" → house "peer1", room 1.
    const address = parseDeviceId(deviceId);
    if (!address) throw new DeviceNotFoundError(deviceId);

    // 2. Find the house. A plain string is matter.js's local id ("peer1").
    const peer = node.peers.get(address.peerId);
    if (!peer) throw new DeviceNotFoundError(deviceId);

    // 3. Go to the room.
    if (!peer.endpoints.has(address.room)) throw new DeviceNotFoundError(deviceId);
    const room = peer.endpoints.for(address.room);

    // 4. Check the room has a light switch before pressing anything.
    if (!room.behaviors.has(OnOffClient.id)) throw new UnsupportedAbilityError(deviceId, "onOff");

    // 5. Press the button and wait for the device to confirm, but not forever.
    const buttons = room.commandsOf(OnOffClient);
    const press = action === "on" ? buttons.on() : action === "off" ? buttons.off() : buttons.toggle();
    try {
        await withTimeout(press, timeoutMs, () => new DeviceOfflineError(deviceId, timeoutMs));
    } catch (error) {
        // The device answered with a Matter status like "Failure" or "UnsupportedCommand".
        if (error instanceof StatusResponseError) throw new CommandRejectedError(deviceId, error.bareMessage);
        throw error;
    }
}

/**
 * Resolves/rejects like `promise`, or rejects with onTimeout() if it takes longer than ms.
 * The original promise isn't cancelled (matter.js may keep retrying in the background); we just stop waiting.
 */
export async function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(onTimeout()), ms);
    });
    // If the command fails after we already gave up, don't let it become an unhandled rejection.
    promise.catch(() => {});
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        clearTimeout(timer);
    }
}
