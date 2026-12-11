import { ChangeNotificationService, type ClientNode, type ServerNode } from "@matter/main";
import type { DeviceStore } from "../../core/state.js";
import { inspectDevices } from "./inspect.js";
import { toDevices } from "./translate.js";

// Keeps the DeviceStore (the hub's whiteboard) in sync with what matter.js hears from paired devices.
//
// How updates arrive: matter.js subscribes to every paired device (you see "Subscription successful" in the logs).
// The device then reports every attribute change right away, and sends a keep-alive at least every "max interval"
// (about a minute). If keep-alives stop, matter.js marks the device disconnected and keeps trying to reconnect;
// when the device is back, it reconnects and re-subscribes on its own.
//
// Approach: whenever anything relevant happens, re-translate all Matter devices and hand the full list to the store.
// The store only announces real changes, and at home-hub scale re-translating everything is cheap and can't drift.

const ID_PREFIX = "matter:";

/**
 * Starts keeping `store` up to date. Call it BEFORE node.start(), so the first reports after going online aren't
 * missed. Returns a function that stops listening.
 */
export function connectStore(node: ServerNode, store: DeviceStore): () => void {
    let scheduled = false;

    // Several changes often arrive together (one report can carry many attributes). Batch them into one sync.
    const refresh = () => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => {
            scheduled = false;
            store.sync(ID_PREFIX, toDevices(inspectDevices(node)));
        });
    };

    // 1. Attribute changes on any device: e.g. someone pressed the plug's physical button → onOff changed.
    const changes = node.env.get(ChangeNotificationService);
    changes.change.on(refresh);

    // 2. Connection changes (online/offline), per device. Devices paired later get the same listener.
    const watchPeer = (peer: ClientNode) => peer.lifecycle.connectionStateChanged.on(refresh);
    const unwatchPeer = (peer: ClientNode) => peer.lifecycle.connectionStateChanged.off(refresh);
    node.peers.commissioned.forEach(watchPeer);

    // 3. Devices paired or removed while the hub runs.
    const onAdded = (peer: ClientNode) => {
        watchPeer(peer);
        refresh();
    };
    const onDeleted = (peer: ClientNode) => {
        unwatchPeer(peer);
        refresh();
    };
    node.peers.added.on(onAdded);
    node.peers.deleted.on(onDeleted);

    // Fill the whiteboard with what's known right now (from the saved copy in data/, until devices reconnect).
    refresh();

    return () => {
        changes.change.off(refresh);
        node.peers.commissioned.forEach(unwatchPeer);
        node.peers.added.off(onAdded);
        node.peers.deleted.off(onDeleted);
    };
}
