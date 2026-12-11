import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PairedDeviceInfo } from "../src/adapters/matter/inspect.js";
import { deviceIdFor, parseDeviceId, toDevices } from "../src/adapters/matter/translate.js";

// Fake Matter devices as plain data: no hardware, no matter.js.

const plug: PairedDeviceInfo = {
    id: "peer1",
    name: "Mini Smart Wi-Fi Plug",
    connected: true,
    rooms: [
        { number: 0, clusters: ["descriptor", "basicInformation"] },
        { number: 1, clusters: ["descriptor", "identify", "onOff"], onOff: true },
    ],
};

const powerStrip: PairedDeviceInfo = {
    id: "peer2",
    name: "Power Strip",
    connected: false,
    rooms: [
        { number: 0, clusters: ["descriptor", "basicInformation"] },
        { number: 1, clusters: ["onOff"], onOff: true },
        { number: 2, clusters: ["onOff"], onOff: false },
        { number: 3, clusters: ["onOff"], onOff: false },
        { number: 4, clusters: ["onOff"], onOff: true },
    ],
};

describe("toDevices", () => {
    it("turns a plug's work room into one Device with the onOff ability", () => {
        assert.deepEqual(toDevices([plug]), [
            {
                id: "matter:peer1:1",
                name: "Mini Smart Wi-Fi Plug",
                online: true,
                abilities: { onOff: { on: true } },
            },
        ]);
    });

    it("splits a multi-room device into one Device per room, numbered names", () => {
        const devices = toDevices([powerStrip]);
        assert.deepEqual(
            devices.map(d => [d.id, d.name, d.abilities.onOff?.on]),
            [
                ["matter:peer2:1", "Power Strip 1", true],
                ["matter:peer2:2", "Power Strip 2", false],
                ["matter:peer2:3", "Power Strip 3", false],
                ["matter:peer2:4", "Power Strip 4", true],
            ],
        );
        assert.ok(devices.every(d => d.online === false), "offline node → every device offline");
    });

    it("never turns room 0 into a device, and skips rooms with only housekeeping appliances", () => {
        const odd: PairedDeviceInfo = {
            id: "peer3",
            name: "Odd Gadget",
            connected: true,
            rooms: [
                { number: 0, clusters: ["basicInformation", "onOff"], onOff: true }, // root room never counts
                { number: 1, clusters: ["descriptor", "identify", "groups"] }, // nothing a user would control
            ],
        };
        assert.deepEqual(toDevices([odd]), []);
    });

    it("shows devices the hub can't use yet, with what's unsupported (e.g. a smart lock)", () => {
        const lock: PairedDeviceInfo = {
            id: "peer4",
            name: "Front Door Lock",
            connected: true,
            rooms: [
                { number: 0, clusters: ["descriptor", "basicInformation"] },
                { number: 1, clusters: ["descriptor", "identify", "doorLock", "powerSource"] },
            ],
        };
        assert.deepEqual(toDevices([lock]), [
            {
                id: "matter:peer4:1",
                name: "Front Door Lock",
                online: true,
                abilities: {},
                unsupported: ["doorLock", "powerSource"],
            },
        ]);
    });

    it("lists partly supported features next to the abilities (e.g. a dimmable bulb today)", () => {
        const bulb: PairedDeviceInfo = {
            id: "peer5",
            name: "Dimmable Bulb",
            connected: true,
            rooms: [{ number: 1, clusters: ["descriptor", "identify", "onOff", "levelControl"], onOff: false }],
        };
        const [device] = toDevices([bulb]);
        assert.deepEqual(device?.abilities, { onOff: { on: false } });
        assert.deepEqual(device?.unsupported, ["levelControl"]);
    });

    it("leaves `unsupported` out when everything is supported (the plug)", () => {
        const [device] = toDevices([plug]);
        assert.equal(device !== undefined && "unsupported" in device, false);
    });

    it("handles several nodes and no nodes", () => {
        assert.equal(toDevices([plug, powerStrip]).length, 5);
        assert.deepEqual(toDevices([]), []);
    });
});

describe("device ids", () => {
    it("parses ids this adapter builds (round trip)", () => {
        const address = { peerId: "peer12", room: 3 };
        assert.equal(deviceIdFor(address), "matter:peer12:3");
        assert.deepEqual(parseDeviceId("matter:peer12:3"), address);
    });

    for (const bad of [
        "matter:peer1:0", // root room
        "camera:front-door", // another adapter
        "matter:peer1:abc",
        "matter:peer1:1:2",
        "matter::1",
        "matter:peer1:-1",
        "matter:peer1:01", // leading zero: a second spelling of room 1
        "",
    ]) {
        it(`rejects ${JSON.stringify(bad)}`, () => {
            assert.equal(parseDeviceId(bad), undefined);
        });
    }
});
