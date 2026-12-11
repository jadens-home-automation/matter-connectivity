// The hub's own device model. Every adapter (Matter, cameras, the custom protocol) translates into these types.
// Nothing here may know about Matter or any other protocol.

/**
 * What a device can do. Each key is optional: present means the device has that ability.
 * Add a new ability as one new key; devices are just combinations of abilities.
 */
export interface Abilities {
    /** Can be switched on and off (plugs, lights, fans...). */
    onOff?: { on: boolean };
    /** Can be dimmed. Percent, 0–100. */
    brightness?: { level: number };
    /** Reports whether something (door, window) is open. Read-only. */
    contact?: { open: boolean };
}

/** What can be asked of the onOff ability. */
export type OnOffAction = "on" | "off" | "toggle";

/**
 * What the hub can do with devices, whatever protocol they use. The API calls these; main.ts wires them to the
 * right adapter. Implementations throw core DeviceErrors for expected problems.
 */
export interface DeviceActions {
    setOnOff(deviceId: string, action: OnOffAction): Promise<void>;
    /** Pairs a new device using a pairing code from its setup flow. Never log the code. */
    commission(pairingCode: string): Promise<void>;
}

export interface Device {
    /** Stable, unique id, e.g. "matter:peer1:1". Apps and Atlas refer to devices by this. */
    id: string;
    /** Human-readable name to show the user. */
    name: string;
    /** Whether the hub can currently reach the device. */
    online: boolean;
    abilities: Abilities;
    /**
     * Features the device has that the hub can't use yet, named by the adapter (e.g. "doorLock", "levelControl").
     * Present only when non-empty. Lets the app show "paired, not fully supported yet" instead of hiding the device.
     */
    unsupported?: string[];
}
