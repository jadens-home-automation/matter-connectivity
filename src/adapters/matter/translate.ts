import type { Abilities, Device } from "../../core/devices.js";
import type { PairedDeviceInfo, RoomInfo } from "./inspect.js";

// The translator: Matter's view of a device (houses → rooms → appliances) → the hub's own `Device` model.
// Pure function on plain data: no matter.js, no network, so it's easy to test with fake devices.

/** Room 0 is the "paperwork" room every Matter device has; users never control it. */
const ROOT_ENDPOINT = 0;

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
                id: `matter:${node.id}:${room.number}`,
                // Only add the room number when needed to tell several devices from the same house apart.
                name: workRooms.length > 1 ? `${node.name} ${room.number}` : node.name,
                online: node.connected,
                abilities,
            });
        }
    }

    return devices;
}
