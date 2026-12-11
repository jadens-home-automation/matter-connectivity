// Errors every adapter (Matter, cameras, the custom protocol) uses to report problems with a device.
// Protocol-neutral on purpose: the API (Step 8) maps `code` to a response, the app and Atlas can explain it to the
// user, and nobody has to understand Matter's own errors. No imports.

export type DeviceErrorCode =
    | "not_found" //   no device with this id
    | "unsupported" // the device doesn't have the ability the command needs
    | "offline" //     the device didn't answer in time
    | "rejected" //    the device answered but refused or failed the command
    | "commissioning_failed"; // pairing a new device didn't work (window closed, wrong code, unreachable...)

export class DeviceError extends Error {
    constructor(
        readonly code: DeviceErrorCode,
        readonly deviceId: string,
        message: string,
    ) {
        super(message);
        this.name = new.target.name;
    }
}

export class DeviceNotFoundError extends DeviceError {
    constructor(deviceId: string) {
        super("not_found", deviceId, `No device with id "${deviceId}"`);
    }
}

export class UnsupportedAbilityError extends DeviceError {
    constructor(deviceId: string, ability: string) {
        super("unsupported", deviceId, `Device "${deviceId}" doesn't support ${ability}`);
    }
}

export class DeviceOfflineError extends DeviceError {
    constructor(deviceId: string, timeoutMs: number) {
        super("offline", deviceId, `Device "${deviceId}" didn't respond within ${timeoutMs / 1000} s (offline?)`);
    }
}

export class CommissioningFailedError extends DeviceError {
    /** `reason` must never contain the pairing code. */
    constructor(reason: string) {
        super("commissioning_failed", "", `Pairing failed: ${reason}`);
    }
}

export class CommandRejectedError extends DeviceError {
    constructor(deviceId: string, reason: string) {
        super("rejected", deviceId, `Device "${deviceId}" rejected the command: ${reason}`);
    }
}
