import { chmod, mkdir } from "node:fs/promises";
import { ControllerBehavior, Environment, ServerNode } from "@matter/main";
import { FabricAuthority } from "@matter/main/protocol";

const FABRIC_LABEL = "Home Hub";

/**
 * Starts the Matter controller. On first run this creates a new fabric (root key) in dataDir;
 * on later runs it loads the existing one.
 *
 * `beforeStart` runs after the node exists but before it goes online: the place to attach listeners, because
 * going online immediately reconnects to paired devices and their first reports would otherwise be missed.
 */
export async function startController(
    dataDir: string,
    beforeStart?: (node: ServerNode) => void | Promise<void>,
): Promise<ServerNode> {
    // The fabric keys live here, so only our user may open the folder.
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    await chmod(dataDir, 0o700);

    const env = Environment.default;
    env.vars.set("storage.path", dataDir);
    // We handle Ctrl-C ourselves in main.ts so the whole service shuts down in our order.
    env.vars.set("runtime.signals", false);
    // matter.js logs every message at debug level by default (hex dumps). Keep only warnings and errors unless
    // asked: HUB_MATTER_LOG_LEVEL=debug | info | notice | warn | error.
    env.vars.set("log.level", process.env.HUB_MATTER_LOG_LEVEL ?? "warn");

    const node = await ServerNode.create(ServerNode.RootEndpointWithoutGroupcast.with(ControllerBehavior), {
        id: "hub",
        commissioning: { enabled: false }, // the hub pairs devices; it is never paired itself
        controller: { adminFabricLabel: FABRIC_LABEL },
        subscriptions: { persistenceEnabled: false },
    });

    try {
        const fabricAuthority = await node.env.load(FabricAuthority);
        await fabricAuthority.defaultFabric({ adminFabricLabel: FABRIC_LABEL });
        await beforeStart?.(node);
        await node.start();
    } catch (error) {
        await node.close();
        throw error;
    }

    return node;
}
