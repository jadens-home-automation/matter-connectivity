import { type ClientNode, NetworkClient, Seconds, type ServerNode } from "@matter/main";
import { createLogger } from "../../log.js";

const log = createLogger("matter");

// How quickly the hub notices a device that disappeared (unplugged, Wi-Fi lost).
//
// When the hub subscribes, it asks for a "max interval": the longest the device may stay silent before it must send
// a keep-alive. The hub declares the device gone a bit after that (one missed keep-alive plus a margin), so
// detection takes roughly max interval + margin. matter.js's default let the plug pick ~1 min (~1m39s detection).
//
// 15 s is the requested ceiling. Mains-powered devices (plugs, bulbs) honor it: detection drops to roughly
// 25–35 s for a few tiny extra messages per minute. Battery devices may still choose a longer interval; Matter lets
// the device decide so sleepy sensors don't drain their battery, which is what we want.
// Much lower than ~10 s gains little and makes short Wi-Fi blips show up as false "offline" flickers.
export const MAX_SUBSCRIPTION_INTERVAL = Seconds(15);

/** Applies the subscription settings to one device. If it changes anything, matter.js re-subscribes on its own. */
async function applyTo(peer: ClientNode): Promise<void> {
    const current = peer.stateOf(NetworkClient).defaultSubscription;
    if (current?.maxIntervalCeiling === MAX_SUBSCRIPTION_INTERVAL) return; // already set (it's saved in data/)
    await peer.setStateOf(NetworkClient, {
        defaultSubscription: { maxIntervalCeiling: MAX_SUBSCRIPTION_INTERVAL },
    });
}

/**
 * Applies the subscription settings to every paired device, and to devices paired while the hub runs.
 * Best called before node.start(), so the first subscription already uses them instead of being redone.
 */
export async function applySubscriptionSettings(node: ServerNode): Promise<void> {
    node.peers.added.on(peer => {
        applyTo(peer).catch(error => log.error("could not set subscription settings", { peer: peer.id, error }));
    });
    for (const peer of node.peers.commissioned) {
        await applyTo(peer);
    }
}
