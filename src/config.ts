import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export interface Config {
    /** Folder holding the Matter fabric keys and paired-device data. Security-critical. */
    dataDir: string;
    api: {
        /** Address the API listens on. Default 127.0.0.1: only programs on this machine can reach it. */
        host: string;
        port: number;
    };
}

export function loadConfig(): Config {
    return {
        dataDir: resolve(process.env.HUB_DATA_DIR ?? "data"),
        api: {
            host: process.env.HUB_API_HOST ?? "127.0.0.1",
            port: parsePort(process.env.HUB_API_PORT, 8787),
        },
    };
}

function parsePort(value: string | undefined, fallback: number): number {
    if (value === undefined) return fallback;
    const port = Number(value);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid HUB_API_PORT: ${value}`);
    return port;
}

/** Where the API token is kept when HUB_API_TOKEN isn't set. Inside dataDir, so it's git-ignored and chmod 700. */
export function apiTokenPath(dataDir: string): string {
    return join(dataDir, "api-token");
}

/**
 * The secret every API caller must send. Taken from HUB_API_TOKEN if set; otherwise read from dataDir/api-token,
 * creating a random one (256 bits) the first time. Never log the token itself.
 */
export async function loadApiToken(dataDir: string): Promise<string> {
    const fromEnv = process.env.HUB_API_TOKEN;
    if (fromEnv !== undefined) {
        if (fromEnv.length < 32) throw new Error("HUB_API_TOKEN must be at least 32 characters");
        return fromEnv;
    }

    const path = apiTokenPath(dataDir);
    try {
        const stored = (await readFile(path, "utf8")).trim();
        if (stored.length > 0) return stored;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }

    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const token = randomBytes(32).toString("hex");
    await writeFile(path, token + "\n", { mode: 0o600 });
    await chmod(path, 0o600); // only our user may read it
    return token;
}
