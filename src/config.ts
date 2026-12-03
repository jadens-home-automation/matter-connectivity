import { resolve } from "node:path";

export interface Config {
    /** Folder holding the Matter fabric keys and paired-device data. Security-critical. */
    dataDir: string;
}

export function loadConfig(): Config {
    return {
        dataDir: resolve(process.env.HUB_DATA_DIR ?? "data"),
    };
}
