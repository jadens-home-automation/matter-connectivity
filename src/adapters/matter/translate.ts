import type { Abilities, Device } from "../../core/devices.js";
import type { PairedDeviceInfo, RoomInfo } from "./inspect.js";

// The translator: Matter's view of a device (houses → rooms → appliances) → the hub's own `Device` model.
// Pure function on plain data: no matter.js, no network, so it's easy to test with fake devices.

/** Room 0 is the "paperwork" room every Matter device has; users never control it. */
const ROOT_ENDPOINT = 0;

/** Every Device id this adapter creates starts with this, so ids from other adapters are never mistaken for ours. */
const ID_PREFIX = "matter";

/** Where a Device lives on the Matter side: which paired node (house) and which endpoint (room). */
export interface MatterAddress {
    peerId: string;
    room: number;
}

/** Builds a Device id, e.g. { peerId: "peer1", room: 1 } → "matter:peer1:1". */
export function deviceIdFor({ peerId, room }: MatterAddress): string {
    return `${ID_PREFIX}:${peerId}:${room}`;
}

/**
 * Reverse of deviceIdFor: "matter:peer1:1" → { peerId: "peer1", room: 1 }.
 * Returns undefined for anything that isn't a valid id of ours (other adapters' ids, typos, room 0). Bad ids
 * are expected input (they'll come from the app over the API), so callers decide how to report them.
 */
export function parseDeviceId(id: string): MatterAddress | undefined {
    const parts = id.split(":");
    if (parts.length !== 3) return undefined;

    const [prefix, peerId, roomText] = parts;
    if (prefix !== ID_PREFIX || !peerId || !roomText) return undefined;

    // Whole number without leading zeros, so each device has exactly one valid id ("01" is rejected, not read as 1).
    if (!/^(0|[1-9]\d*)$/.test(roomText)) return undefined;

    const room = Number(roomText);
    if (room === ROOT_ENDPOINT) return undefined;

    return { peerId, room };
}

/** One translation rule per ability. Add brightness, contact, ... here as new rules. */
function abilitiesOf(room: RoomInfo): Abilities {
    const abilities: Abilities = {};
    if (room.onOff !== undefined) {
        abilities.onOff = { on: room.onOff };
    }
    return abilities;
}

export function toDevices(paired: PairedDeviceInfo[]): Device[] {
    const devices: Device[] = [];

    for (const node of paired) {
        // Each work room with at least one known ability becomes one Device (a 4-outlet strip → 4 devices).
        const workRooms = node.rooms
            .filter(room => room.number !== ROOT_ENDPOINT)
            .map(room => ({ room, abilities: abilitiesOf(room) }))
            .filter(({ abilities }) => Object.keys(abilities).length > 0);

        for (const { room, abilities } of workRooms) {
            devices.push({
                id: deviceIdFor({ peerId: node.id, room: room.number }),
                // Only add the room number when needed to tell several devices from the same house apart.
                name: workRooms.length > 1 ? `${node.name} ${room.number}` : node.name,
                online: node.connected,
                abilities,
            });
        }
    }

    return devices;
}
