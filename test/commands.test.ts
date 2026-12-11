import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ServerNode } from "@matter/main";
import { Status, StatusResponseError } from "@matter/main/types";
import { setOnOff, withTimeout } from "../src/adapters/matter/commands.js";
import { DeviceError, type DeviceErrorCode } from "../src/core/errors.js";

// A fake Matter controller with just enough shape for setOnOff: peers → endpoints → behaviors/commands.
// This is "mocking the Matter layer": no network, no real devices.

type Press = () => Promise<void>;

function fakeController(options: { hasOnOff?: boolean; press?: Press } = {}) {
    const pressed: string[] = [];
    const press: Press = options.press ?? (async () => {});
    const buttons = {
        on: () => {
            pressed.push("on");
            return press();
        },
        off: () => {
            pressed.push("off");
            return press();
        },
        toggle: () => {
            pressed.push("toggle");
            return press();
        },
    };
    const room = {
        behaviors: { has: (id: string) => id === "onOff" && (options.hasOnOff ?? true) },
        commandsOf: () => buttons,
    };
    const peer = { endpoints: { has: (n: number) => n === 1, for: () => room } };
    const node = { peers: { get: (id: string) => (id === "peer1" ? peer : undefined) } };
    return { node: node as unknown as ServerNode, pressed };
}

async function expectDeviceError(promise: Promise<unknown>, code: DeviceErrorCode) {
    await assert.rejects(promise, (error: unknown) => {
        assert.ok(error instanceof DeviceError, `expected a DeviceError, got ${String(error)}`);
        assert.equal(error.code, code);
        return true;
    });
}

describe("setOnOff", () => {
    it("presses the right button", async () => {
        const { node, pressed } = fakeController();
        await setOnOff(node, "matter:peer1:1", "on");
        await setOnOff(node, "matter:peer1:1", "off");
        await setOnOff(node, "matter:peer1:1", "toggle");
        assert.deepEqual(pressed, ["on", "off", "toggle"]);
    });

    it("not_found for bad ids, unknown nodes and unknown rooms", async () => {
        const { node, pressed } = fakeController();
        await expectDeviceError(setOnOff(node, "camera:door", "on"), "not_found");
        await expectDeviceError(setOnOff(node, "matter:peer9:1", "on"), "not_found");
        await expectDeviceError(setOnOff(node, "matter:peer1:7", "on"), "not_found");
        assert.deepEqual(pressed, [], "nothing was pressed");
    });

    it("unsupported when the room has no OnOff appliance", async () => {
        const { node, pressed } = fakeController({ hasOnOff: false });
        await expectDeviceError(setOnOff(node, "matter:peer1:1", "on"), "unsupported");
        assert.deepEqual(pressed, []);
    });

    it("offline when the device doesn't answer in time", async () => {
        const { node } = fakeController({ press: () => new Promise(() => {}) }); // never answers
        await expectDeviceError(setOnOff(node, "matter:peer1:1", "on", 50), "offline");
    });

    it("rejected when the device answers with a Matter error status", async () => {
        const { node } = fakeController({
            press: async () => {
                throw StatusResponseError.create(Status.Failure, "device said no");
            },
        });
        await expectDeviceError(setOnOff(node, "matter:peer1:1", "on"), "rejected");
    });

    it("lets unexpected errors through unchanged", async () => {
        const { node } = fakeController({
            press: async () => {
                throw new TypeError("bug");
            },
        });
        await assert.rejects(setOnOff(node, "matter:peer1:1", "on"), TypeError);
    });
});

describe("withTimeout", () => {
    const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const timeoutError = () => new Error("timed out");

    it("returns the result when fast enough", async () => {
        assert.equal(await withTimeout(Promise.resolve(42), 100, timeoutError), 42);
    });

    it("rejects with the timeout error when too slow", async () => {
        await assert.rejects(withTimeout(sleep(500), 20, timeoutError), /timed out/);
    });

    it("doesn't cause an unhandled rejection when the slow promise fails later", async () => {
        const late = sleep(40).then(() => {
            throw new Error("late failure");
        });
        await assert.rejects(withTimeout(late, 10, timeoutError), /timed out/);
        await sleep(60); // the test runner would report an unhandled rejection here if it leaked
    });
});
