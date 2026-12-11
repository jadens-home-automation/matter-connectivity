import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Device } from "../src/core/devices.js";
import { DeviceStore, type DeviceChange } from "../src/core/state.js";

function device(id: string, on: boolean, online = true): Device {
    return { id, name: id, online, abilities: { onOff: { on } } };
}

function recorder(store: DeviceStore) {
    const changes: DeviceChange[] = [];
    store.subscribe(change => changes.push(change));
    return changes;
}

describe("DeviceStore", () => {
    it("announces added devices", () => {
        const store = new DeviceStore();
        const changes = recorder(store);
        store.sync("matter:", [device("matter:p:1", true)]);
        assert.deepEqual(
            changes.map(c => c.kind),
            ["added"],
        );
        assert.deepEqual(store.all(), [device("matter:p:1", true)]);
    });

    it("announces only real changes (no-op syncs are silent)", () => {
        const store = new DeviceStore();
        store.sync("matter:", [device("matter:p:1", true)]);
        const changes = recorder(store);

        store.sync("matter:", [device("matter:p:1", true)]); // same state
        assert.equal(changes.length, 0);

        store.sync("matter:", [device("matter:p:1", false)]); // button pressed
        assert.equal(changes.length, 1);
        const change = changes[0];
        assert.ok(change?.kind === "updated", "expected one update");
        assert.equal(change.previous.abilities.onOff?.on, true);
        assert.equal(change.device.abilities.onOff?.on, false);
    });

    it("announces online/offline as an update", () => {
        const store = new DeviceStore();
        store.sync("matter:", [device("matter:p:1", true, true)]);
        const changes = recorder(store);
        store.sync("matter:", [device("matter:p:1", true, false)]); // unplugged
        assert.equal(changes[0]?.kind, "updated");
        assert.equal(store.get("matter:p:1")?.online, false);
    });

    it("removes devices an adapter no longer reports, but only that adapter's", () => {
        const store = new DeviceStore();
        store.sync("matter:", [device("matter:p:1", true), device("matter:p:2", true)]);
        store.sync("camera:", [device("camera:door", false)]);
        const changes = recorder(store);

        store.sync("matter:", [device("matter:p:1", true)]);

        assert.deepEqual(
            changes.map(c => [c.kind, c.device.id]),
            [["removed", "matter:p:2"]],
        );
        assert.ok(store.get("camera:door"), "other adapters' devices are untouched");
    });

    it("keeps notifying other listeners when one throws", () => {
        const store = new DeviceStore();
        store.subscribe(() => {
            throw new Error("broken listener");
        });
        const changes = recorder(store);
        store.sync("matter:", [device("matter:p:1", true)]);
        assert.equal(changes.length, 1);
    });

    it("stops notifying after unsubscribe", () => {
        const store = new DeviceStore();
        const changes: DeviceChange[] = [];
        const unsubscribe = store.subscribe(change => changes.push(change));
        unsubscribe();
        store.sync("matter:", [device("matter:p:1", true)]);
        assert.equal(changes.length, 0);
    });
});
