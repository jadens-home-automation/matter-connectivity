import { createLogger } from "../log.js";
import type { Device } from "./devices.js";

const log = createLogger("store");

// The hub's "whiteboard": the current state of every device, from every adapter, plus announcements when something
// changes. Adapters write to it; the API (Step 8), automations and Atlas read from it and listen to it.
// No protocol knowledge here.

export type DeviceChange =
    | { kind: "added"; device: Device }
    | { kind: "updated"; device: Device; previous: Device }
    | { kind: "removed"; device: Device };

export type DeviceChangeListener = (change: DeviceChange) => void;

export class DeviceStore {
    readonly #devices = new Map<string, Device>();
    readonly #listeners = new Set<DeviceChangeListener>();

    all(): Device[] {
        return [...this.#devices.values()];
    }

    get(id: string): Device | undefined {
        return this.#devices.get(id);
    }

    /** Starts listening for changes. Returns a function that stops listening. */
    subscribe(listener: DeviceChangeListener): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    /**
     * Replaces everything one adapter knows with its latest full list. Every device whose id starts with `idPrefix`
     * (e.g. "matter:") belongs to that adapter. Announces only what actually changed, so adapters can call this as
     * often as they like.
     */
    sync(idPrefix: string, devices: Device[]): void {
        const seen = new Set<string>();

        for (const device of devices) {
            seen.add(device.id);
            const previous = this.#devices.get(device.id);
            if (previous && sameDevice(previous, device)) continue;

            this.#devices.set(device.id, device);
            this.#announce(previous ? { kind: "updated", device, previous } : { kind: "added", device });
        }

        for (const [id, device] of this.#devices) {
            if (id.startsWith(idPrefix) && !seen.has(id)) {
                this.#devices.delete(id);
                this.#announce({ kind: "removed", device });
            }
        }
    }

    #announce(change: DeviceChange): void {
        for (const listener of this.#listeners) {
            try {
                listener(change);
            } catch (error) {
                // One broken listener must not stop the others (or the adapter that made the change).
                log.error("listener failed", { deviceId: change.device.id, error });
            }
        }
    }
}

/** Devices are small plain data, so comparing their JSON is a simple, good-enough equality check. */
function sameDevice(a: Device, b: Device): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}
