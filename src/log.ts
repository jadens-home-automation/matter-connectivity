// The hub's own logger. Small on purpose: levels, a scope per area ("api", "devices", ...), extra fields, and two
// output formats:
//   pretty (default): "2026-12-11T10:00:00.000Z INFO  [api] listening url=http://127.0.0.1:8787" (for humans)
//   json:             one JSON object per line (for the Jetson: journald and log tools can search the fields)
// Set with HUB_LOG_LEVEL (debug | info | warn | error, default info) and HUB_LOG_FORMAT (pretty | json).
// Never pass secrets (keys, pairing codes, API tokens) as messages or fields.

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

const RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function parseLevel(value: string | undefined): LogLevel {
    return value !== undefined && value in RANK ? (value as LogLevel) : "info";
}

const minLevel = parseLevel(process.env.HUB_LOG_LEVEL);
const json = process.env.HUB_LOG_FORMAT === "json";

export interface Logger {
    debug(message: string, fields?: LogFields): void;
    info(message: string, fields?: LogFields): void;
    warn(message: string, fields?: LogFields): void;
    error(message: string, fields?: LogFields): void;
}

export function createLogger(scope: string): Logger {
    const write = (level: LogLevel, message: string, fields?: LogFields) => {
        if (RANK[level] < RANK[minLevel]) return;
        const line = json ? formatJson(level, scope, message, fields) : formatPretty(level, scope, message, fields);
        // warnings and errors go to stderr, the rest to stdout (the usual convention; systemd keeps both)
        (RANK[level] >= RANK.warn ? process.stderr : process.stdout).write(`${line}\n`);
    };
    return {
        debug: (message, fields) => write("debug", message, fields),
        info: (message, fields) => write("info", message, fields),
        warn: (message, fields) => write("warn", message, fields),
        error: (message, fields) => write("error", message, fields),
    };
}

function formatPretty(level: LogLevel, scope: string, message: string, fields?: LogFields): string {
    const extras = fields
        ? Object.entries(fields)
              .map(([key, value]) => `${key}=${typeof value === "string" ? value : stringify(value)}`)
              .join(" ")
        : "";
    return `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${scope}] ${message}${extras ? ` ${extras}` : ""}`;
}

function formatJson(level: LogLevel, scope: string, message: string, fields?: LogFields): string {
    const entry: LogFields = { time: new Date().toISOString(), level, scope, msg: message };
    for (const [key, value] of Object.entries(fields ?? {})) entry[key] = serializable(value);
    return JSON.stringify(entry);
}

/** Errors don't JSON-serialize on their own; keep their name, message and stack. */
function serializable(value: unknown): unknown {
    if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
    return value;
}

function stringify(value: unknown): string {
    if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
    try {
        return JSON.stringify(value);
    } catch {
        return String(value);
    }
}
