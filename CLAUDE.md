# Matter connectivity service (home hub)

Context for any agent working in this repo. Read it all before responding.

---

## 1. How to work with the user (most important)

The user is a senior CS student building this project **to learn**. They know Python, JavaScript and C well (only basic Java).
Do not explain loops, functions, HTTP, git or other CS basics. What they lack is advanced, domain-specific knowledge.

**Teaching rules (apply for the whole project):**

1. **Don't write the codebase for them.** Explain the concept, tell them what to build, let them write it, then review it.
   Exception: if they explicitly ask you to implement something, do it, then explain what you wrote.
   (They did this once for Step 3.)
2. **Go very slowly.** One small concept or task per message. Use plain, simple, "explain it like I'm a child"
   language and everyday analogies. They explicitly said a compact multi-concept overview was "way too fast."
3. Snippets under ~15 lines are fine to show an unfamiliar API. Larger code only if they ask.
4. After each step, give a **"Done when:"** check so they can verify it works.
5. Ask a quick comprehension question now and then.
6. **matter.js's API changes between versions.** Check the installed package or its current docs before giving API
   advice. Don't guess. (0.18 replaced the whole controller API; see section 6.)
7. If they ask for a summary/explanation, answer directly; don't push them back to the task in the same breath
   more than necessary.

**Analogies already established (reuse them for consistency):**

| Matter term | Analogy used |
|---|---|
| Node | a house (one physical device) |
| Endpoint | a numbered room. Room 0 = "paperwork office" (device info, network setup), present on every device. Room 1+ = rooms where real work happens. A 4-outlet strip has rooms 1–4. |
| Cluster | an appliance in a room (`OnOff` = light switch, `LevelControl` = dimmer knob, `BooleanState` = open/closed reporter). One job = one appliance. |
| Attribute | a display screen showing current state (Read it) |
| Command | a button (Invoke/press it) |
| Event | a diary of what happened, with timestamps |
| Fabric | a family that uses a wax seal. The **root key** is the seal; each member gets an ID card stamped with it (a **NOC**). Only the hub holds the seal; devices hold their own ID card + what the seal looks like (root public cert). |
| matter.js | a car engine. The matter.js shell was someone else's car (human types commands); we are building our own car around the same engine, with an API as its controls. |
| Commissioning window | a door. `CM=0` closed, `CM=1` open (basic), `CM=2` open (enhanced, opened by an existing admin's "share"). |

---

## 2. The project

A home automation + security system. **The hub is a Jetson Orin Nano**; every device reports to it.
Sibling repos in `~/Coding/home-automation/`:

- `doorbell-camera/`: Tapo C100 over RTSP, face recognition (OpenCV YuNet + SFace)
- `voice-assistant/`: **Atlas**, the voice assistant (uses Claude as its LLM)
- `mobile-app/`: the user's own mobile app
- `matter-playground/`: throwaway folder with the matter.js shell (see section 7)
- `matter-connectivity/`: **this repo**: the Matter support service only

This repo is a **standalone service**. Atlas, the mobile app and automations will talk to it later through a **local API**.

### Milestone goal

On the laptop (same network as a real Matter device):

- commission (pair) a Matter device
- list devices and see their state
- turn a light/plug on/off and set brightness
- get live updates when the device changes elsewhere (e.g. physical button)
- restart the program and still have the devices (persistent pairing)

The same code must later run on the **Jetson (Linux, ARM64)**. Nothing macOS-only.

### Design decisions (already made, don't re-argue unless something is broken)

- **Matter-first.** High-quality, seamless support for good devices, not every device. **No Home Assistant.**
- **Adapter architecture.** The core uses the user's own internal device model. Matter is one adapter that
  translates into it.
- **Ability-based device model (decided in Step 5).** A device is `id`, `name`, `online` plus a set of
  **abilities** (like Google Home "traits" / SmartThings "capabilities"), e.g. `onOff { on }`,
  `brightness { level }` (0–100 %), `contact { open }`. Abilities are written once; new devices are combinations
  of existing abilities. This replaced the original fixed-kinds idea (`Plug`, `Light`, `ContactSensor`) because
  writing every kind felt like too much work and would leave devices unsupported. Matter clusters map almost
  1:1 to abilities (`OnOff` → `onOff`, `LevelControl` → `brightness`, `BooleanState` → `contact`). Devices with
  unknown clusters still appear, with only their known abilities, plus an `unsupported` list of the clusters the
  hub can't use yet; a device with **no** known ability still appears (abilities `{}`), so a paired lock doesn't
  look like a failed pairing. Matter's raw device-type list is not exposed
  to the app. Later: an RTSP/ONVIF camera
  adapter and the user's own proprietary-protocol adapter. **Nothing outside `src/adapters/matter/` imports Matter
  types.** `core/` never imports from `adapters/`.
- **Local only.** Hub ↔ device traffic stays on the LAN. No cloud.
- **Thread later.** This milestone uses Matter-over-Wi-Fi. On the Jetson: internal Thread radio (ESP32-H2/C6 or
  nRF52840 as an OpenThread RCP over UART) + OpenThread Border Router. Adding Thread must need no changes to the
  Matter code (Thread devices are still IPv6 to the controller once a border router exists).
- **Own devices later** with their own protocol; Matter stays the secondary option for third-party devices.
- **Stack:** TypeScript + Node.js + **matter.js** as the controller. `chip-tool` (connectedhomeip) is only a possible
  learning/debug comparison tool, not used. The user asked why not connectedhomeip: it's the CSA's C++ reference
  implementation (mainly used for device firmware); matter.js follows the same spec, fits TS, and needs no huge C++
  build. Both would be valid; matter.js was kept.
- **Local API:** REST for commands + WebSocket for live state. Bind to localhost by default, require an API token.

### Control & commissioning architecture (decided in conversation)

- **Only the hub speaks Matter.** It is the single Matter admin and the only holder of fabric keys.
  `Phone app → (hub's local API: REST/WS) → Hub → (Matter) → device`. The phone never talks Matter directly.
- **Commissioning is phone-first** (like Apple/Google/SmartThings). The user explicitly rejected "hub does BLE"
  because the hub can't be carried to the device. Flow:
  1. User scans the Matter QR code in the user's own mobile app.
  2. The phone OS does BLE + Wi-Fi provisioning: iOS `MatterSupport` framework / Android Google Play Services Matter
     API (check current Apple/Google docs when building; these APIs change).
  3. The OS opens a commissioning window and hands the app a code.
  4. App sends it to the hub: `POST /commission { code }`.
  5. Hub does **on-network commissioning** and becomes the device's admin.
- So **the hub never needs Bluetooth.** Its only commissioning job is on-network pairing with a code.
  A "hub tries BLE first, phone as fallback" hybrid was mentioned by the user as an idea; it's deferred, not planned.
- **Testing before the mobile app exists:** Apple Home (or Google Home) stands in for steps 2–3: add the device there,
  "Turn On Pairing Mode" → code → pair the hub with it.
- **Remote access** (phone away from home) is a later topic (e.g. VPN like Tailscale, or a relay). For now phone and
  hub are on the same Wi-Fi.

---

## 3. Hardware & network

- **Device:** TP-Link **Tapo P125M** smart plug (Matter over Wi-Fi; device type 266 `OnOffPlugInUnit`, vendor 4488
  = TP-Link). Endpoint 1 has `OnOff` (plus `Identify`, `Groups`, `Descriptor`).
- **Laptop:** macOS, Node **v26**, npm **v11**, TypeScript **7**. Same Wi-Fi as the plug, VPN off. mDNS + IPv6 work.
  macOS firewall is off.
- **Current plug state:** commissioned into **Apple Home** (first admin), the **matter.js shell's fabric** (from
  Step 1, to be removed) and **this service's fabric** ("Home Hub", local id `peer1`, address `@1:1`, Step 4).
  Devices usually allow ~5 fabrics; Apple may use two.
- Jetson: check later that it actually has Bluetooth/Wi-Fi hardware (only relevant if hub-side BLE is ever added).

---

## 4. Plan and progress

One phase at a time; don't jump ahead.

| Step | Goal | Status |
|---|---|---|
| 0 | Concepts: nodes → endpoints → clusters → attributes/commands/events; Read/Write/Invoke/Subscribe; commissioning; fabrics/NOCs; multi-admin | ✅ Done (taught slowly with analogies; events concept was cut short at user's request: "I'll learn as we build") |
| 1 | Watch Matter work: commission + toggle + read `OnOff` with an existing tool | ✅ Done (matter.js shell; plug toggled and read from terminal) |
| 2 | Repo skeleton: layout, TypeScript, config; empty service logs "ready" | ✅ Done. Lint + tests deliberately deferred to Step 9. User prefers creating folders as needed rather than up front. |
| 3 | Controller + persistent storage; clean shutdown; storage survives restart | ✅ Done and verified (two runs, same fabric ID). Committed. |
| 4 | Commissioning from own code: on-network with a pairing code (Apple Home "Turn On Pairing Mode" = multi-admin). BLE is **not** needed on the hub (see section 2). Done when: pair via own command, still paired after restart. | ✅ Done and verified: `npm run commission` paired the plug (`Paired. Device id: peer1`); `npm run dev` afterwards restored it from `data/` and reconnected via CASE with no code, then subscribed automatically. Open issue: device attestation not fully checked (see section 9). |
| 5 | Read endpoints/clusters → map to internal model; handle multi-endpoint devices (don't assume endpoint 1; enumerate). Parts: (1) ability-based model in `src/core/devices.ts`, (2) read endpoints/clusters via matter.js, (3) translate to the model, (4) `list devices` command. Done when: `list devices` prints the plug with its `onOff` ability and state. | ✅ Done and verified live on the home network: `npm run devices` printed `{ id: "matter:peer1:1", name: "Mini Smart Wi-Fi Plug", online: true, abilities: { onOff: { on: true } } }`. Only the `onOff` rule exists so far; brightness/contact rules come later. |
| 6 | Commands: `OnOff` on/off/toggle, `LevelControl` brightness through the adapter; errors/timeouts (offline). Parts: (1) parseDeviceId ✅, (2) adapter function that invokes On/Off/Toggle on the right endpoint (API verified: `node.peers.get("peer1")` → `peer.endpoints.for(room).commandsOf(OnOffClient).on()/off()/toggle()`), (3) errors: unknown device, missing ability, offline/timeout, (4) `npm run set -- <id> on|off|toggle`. Brightness deferred until a dimmable device is available (the plug has no LevelControl). | 🟡 Parts 1–2 done, basic Part 4 CLI exists (`npm run set -- <id> on\|off\|toggle`). ✅ Done (brightness deferred). Typed errors + 10 s command timeout. Verified: bad ids → `[not_found]`; withTimeout tested with fake promises; **user confirmed on hardware** that toggling switches the plug and the unplugged case fails with `[offline]`. |
| 7 | Subscriptions → internal state store; intervals; device drop-off and return. Done when: physical button updates state within 1–2 s. | ✅ Done. All 4 parts built (`core/state.ts`, `adapters/matter/live.ts`, `beforeStart` hook in controller, `main.ts` prints `[device] …` lines). Max subscription interval lowered to 15 s (user's choice; was ~1 min → ~1m39s offline detection). User confirmed on hardware that it works with the 15 s interval. |
| 8 | Local API: REST (list, get state, command, start commissioning) + WebSocket events; localhost by default; API token. Done when: control via `curl` and watch events in a WS client. | ✅ Done (`src/api/server.ts`, token + host/port in `config.ts`, wired in `main.ts`). Verified on a throwaway hub (separate `HUB_DATA_DIR`, no devices): 401 without/wrong token, 200 list, 404s, 400 bad body/JSON, 502 commissioning_failed for a malformed code (code not logged), WS rejected without token and snapshot with token, binds 127.0.0.1 only, token file 0600, clean shutdown. **User confirmed on the real hub:** `curl` toggle switches the plug and the change shows up on the WebSocket (`wscat`). |
| 9 | Tests (mock Matter layer), lint, structured logging, graceful shutdown, reconnect recovery. Done when: tests pass and unplug/replug doesn't crash the service. | ✅ Done. `npm run check` (typecheck incl. tests + Biome lint + 36 node:test tests) passes. Logging via `src/log.ts`; matter.js quieted to warn. Shutdown hardened (crash handlers, 10 s force-exit). Live run on the real plug: ~8 log lines, clean SIGTERM stop. User confirmed unplug/replug: OFFLINE → online, no crash. |
| 10 | Jetson plan (discussion only unless asked): systemd service, network/IPv6 checks, Thread RCP + OTBR, passing Thread dataset to the controller. | |

---

## 5. Current code

```
matter-connectivity/
  CLAUDE.md
  package.json            "type": "module"; scripts: dev = tsx src/main.ts, commission, devices, set (CLIs),
                          typecheck = tsc --noEmit -p tsconfig.test.json (src + test), test = tsx --test
                          test/*.test.ts (Node's built-in runner), lint = biome lint, check = all three.
                          Deps pinned exact where picked in Step 8/9: ws 8.23.0, @biomejs/biome 2.6.8.
  tsconfig.test.json      extends tsconfig.json, rootDir ".", noEmit, includes src + test (for type-checking tests).
  biome.json              Biome linter (recommended rules, formatter off). Architecture rules via
                          noRestrictedImports: src/core/** may not import @matter/**, ws, ../adapters/**, ../api/**;
                          src/api/** may not import @matter/** or ../adapters/**. (Note: "@matter/*" only matches one
                          level; "@matter/**" is needed for deep imports like @matter/main/behaviors/on-off.)
                          typescript-eslint was not used: it doesn't support TypeScript 7 (peer typescript <6.1).
  test/                   translate.test.ts (toDevices, power strip, ids), state.test.ts (DeviceStore),
                          commands.test.ts (setOnOff against a fake ServerNode: peers → endpoints → commands;
                          not_found/unsupported/offline/rejected; withTimeout), api.test.ts (real API on port 0 with a
                          fake DeviceActions: auth, routes, validation, error→status mapping, WS snapshot + change).
                          The "[store] listener failed … broken listener" ERROR line during tests is expected.
  tsconfig.json           target ES2023, module/moduleResolution NodeNext, strict, rootDir src, outDir dist,
                          skipLibCheck, types: ["node"]
  .gitignore              node_modules/, data/, dist/
  data/                   chmod 700. matter.js storage (fabric keys!). git-ignored.
  src/
    log.ts                createLogger(scope) → { debug, info, warn, error }(message, fields?). HUB_LOG_LEVEL
                          (debug|info|warn|error, default info), HUB_LOG_FORMAT=json for one JSON object per line
                          (for the Jetson/journald); warn/error → stderr. Used by the service code (main, api, store,
                          matter subscriptions); the interactive CLIs keep plain console output.
    main.ts               (Step 9) logs via createLogger("hub") / ("devices"); uncaughtException and
                          unhandledRejection → log + graceful shutdown with exit code 1; shutdown force-exits after
                          SHUTDOWN_TIMEOUT_MS = 10 s; SIGINT and SIGTERM (systemd stop) handled; API start failure →
                          close controller, exit 1.
                          (Step 8) builds DeviceActions { setOnOff, commission } from the Matter adapter, starts the
                          API after the controller (closes the controller if the API fails to start, e.g. port in
                          use), prints "API listening on …" and the token file path. Shutdown order: api.close() →
                          stop listening → controller.close().
                          Also creates a DeviceStore and prints every change ("[device] updated <name> (<id>): online, on
                          → online, off"); startController(dataDir, async node => { connectStore(node, store);
                          await applySubscriptionSettings(node) }) so both happen before going online; logs "ready". SIGINT/SIGTERM → stop listening →
                          controller.close() → "stopped" (shuttingDown flag prevents double close)
    config.ts             loadConfig(): { dataDir: resolve(HUB_DATA_DIR ?? "data"), api: { host: HUB_API_HOST ??
                          "127.0.0.1", port: HUB_API_PORT ?? 8787 } }. loadApiToken(dataDir): HUB_API_TOKEN (≥32
                          chars) or dataDir/api-token, created on first run (32 random bytes hex, chmod 600).
                          apiTokenPath(dataDir). The token is never logged; main.ts prints only its file path.
    api/
      server.ts           startApi({ host, port, token, store, actions }) → { url, close() }. node:http + ws@8.23.0
                          (pinned exact; chosen as a ≥2-week-old release). No Matter imports. Every request and the
                          WS upgrade need "Authorization: Bearer <token>" (sha256 + timingSafeEqual compare).
                          Routes: GET /devices, GET /devices/:id, POST /devices/:id/commands { onOff: on|off|toggle }
                          (returns store's device), POST /commission { code } (→ { ok: true }). WS /events: sends
                          { type: "snapshot", devices } then { type: "device", change, device } per DeviceStore
                          change. Errors: { error: { code, message } }; DeviceError → not_found 404, unsupported
                          422, offline 504, rejected 502, commissioning_failed 502; RequestError 400/401/404/413;
                          unexpected → logged, 500 "internal". Body limit 16 KiB.
    cli/
      commission.ts       one-off command: prompts for the pairing code (prompt, not argv, so it never lands in shell
                          history), normalizes "1234-567-8901" → digits ("MT:" QR payloads kept as-is), starts the
                          controller, pairs, prints the device id, always closes the controller in `finally`.
                          Never logs the code; errors print only error.message. Must not run while `npm run dev` runs
                          (both lock data/).
      set.ts              `npm run set -- <id> on|off|toggle`: validates args, starts controller, waits up to 15 s
                          for connections, calls setOnOff, prints OK, "Command failed [<code>]: <message>" for
                          DeviceErrors, or "Unexpected error:" with the full error otherwise; closes.
      list-devices.ts     `npm run devices` (`-- --raw` also prints Matter's rooms/clusters): starts the controller,
                          waits up to 15 s for peers to connect, prints toDevices(inspectDevices(...)), closes.
    core/
      state.ts            DeviceStore, the hub's "whiteboard": all() / get(id) / subscribe(listener) → unsubscribe /
                          sync(idPrefix, devices). sync replaces one adapter's devices (by id prefix, e.g. "matter:")
                          and announces only real changes as DeviceChange { kind: "added"|"updated"(with previous)|
                          "removed", device } (equality via JSON). A throwing listener is logged, others still run.
                          Imports only ./devices.js.
      errors.ts           Protocol-neutral DeviceError { code: "not_found"|"unsupported"|"offline"|"rejected",
                          deviceId, message } + subclasses DeviceNotFoundError, UnsupportedAbilityError,
                          DeviceOfflineError, CommandRejectedError. All adapters throw these; the API (Step 8) will
                          map `code` to responses. No imports.
      devices.ts          Abilities { onOff?, brightness? (0–100 %), contact? } and Device { id, name, online,
                          abilities, unsupported?: string[] (adapter's feature names, only when non-empty) }; OnOffAction; DeviceActions { setOnOff(id, action), commission(code) }, the
                          protocol-free interface the API calls. No imports.
    adapters/matter/
      inspect.ts          waitForConnections(node, ms) (polls peer.lifecycle.isConnected); inspectDevices(node) →
                          plain PairedDeviceInfo[] { id, name (nodeLabel || productName), connected,
                          rooms: { number, clusters (behaviors.supported keys), onOff? } }.
                          Uses BasicInformationClient / OnOffClient from @matter/main/behaviors/*.
      translate.ts        toDevices(paired): Device[]. Pure function, no matter.js. Skips room 0; one Device per
                          work room that has ≥1 known ability OR ≥1 unsupported cluster (not in SUPPORTED_CLUSTERS
                          = { onOff } nor HOUSEKEEPING_CLUSTERS = descriptor, identify, groups, scenesManagement,
                          binding, fixedLabel, userLabel); `unsupported` set only when non-empty. When adding an
                          ability, add its rule in abilitiesOf AND its cluster id to SUPPORTED_CLUSTERS; id = "matter:<peerId>:<room>"; room number appended
                          to the name only if the node has several work rooms. One rule per ability
                          (abilitiesOf); only onOff so far.
                          Also deviceIdFor({ peerId, room }) and parseDeviceId(id) → MatterAddress | undefined
                          (Step 6 Part 1). parseDeviceId returns undefined (doesn't throw) for: non-"matter" prefix,
                          wrong part count, empty peer, non-integer or leading-zero room, room 0. Bad ids are
                          expected API input; callers (later the API) turn undefined into a "device not found".
      commands.ts         setOnOff(node, deviceId, "on"|"off"|"toggle", timeoutMs = COMMAND_TIMEOUT_MS 10 s):
                          parseDeviceId → node.peers.get(peerId) → endpoints.has/for(room) →
                          behaviors.has(OnOffClient.id) → commandsOf(OnOffClient).on/off/toggle() wrapped in
                          withTimeout(). Throws core errors: DeviceNotFoundError, UnsupportedAbilityError,
                          DeviceOfflineError (timeout), CommandRejectedError (matter.js StatusResponseError, from
                          @matter/main/types). withTimeout races the command against a timer; it does not cancel
                          the matter.js call (which may keep retrying) and swallows its late rejection.
      live.ts             connectStore(node, store) → stop(). Must be called before node.start() (via the
                          beforeStart hook). On any ChangeNotificationService change, any peer's
                          lifecycle.connectionStateChanged, or peers.added/deleted, it schedules one batched
                          (queueMicrotask) refresh: store.sync("matter:", toDevices(inspectDevices(node))).
                          Re-translating everything each time is deliberate (cheap at home scale, can't drift).
      subscriptions.ts    MAX_SUBSCRIPTION_INTERVAL = Seconds(15). applySubscriptionSettings(node) sets
                          peer.setStateOf(NetworkClient, { defaultSubscription: { maxIntervalCeiling } }) on every
                          paired peer (skips if already set; the value is persisted) and on peers.added; matter.js
                          re-subscribes when defaultSubscription changes. It's a requested ceiling: mains devices
                          honor it, battery/ICD devices may pick longer (intended, saves their battery). Below ~10 s
                          risks false "offline" flickers on Wi-Fi blips.
      controller.ts       startController(dataDir, beforeStart?): ServerNode; beforeStart(node) (may be async,
                          awaited) runs after defaultFabric() and before node.start()
      commission.ts       normalizePairingCode(input) (moved here from the CLI). commissionDevice(node, code):
                          Promise<string> = node.peers.commission({ pairingCode: normalized, timeout: Seconds(60) });
                          wraps failures in CommissioningFailedError (core). Returns client.id
                          (matter.js local id like "peer1", not the Matter node id) as a plain string so Matter
                          types stay inside the adapter.
```

On `npm run dev`, matter.js automatically restores commissioned peers from `data/` (endpoint structure is cached,
e.g. `hub.@1:1.ep1 ... OnOffPlugInUnit`), reconnects with CASE (`Sigma1/2/3`, "Restored 1 resumption records"),
and subscribes (`Subscription successful ... interval ~1m`). No code was written for this; it's the default
`autoStartCommissionedPeers` behavior.

`startController` does: mkdir + chmod 700 on dataDir → `Environment.default.vars.set("storage.path", dataDir)` →
`vars.set("log.level", HUB_MATTER_LOG_LEVEL ?? "warn")` (matter.js defaults to debug with hex dumps) →
`vars.set("runtime.signals", false)` (main.ts owns shutdown order, so matter.js must not handle Ctrl-C itself) →
`ServerNode.create(ServerNode.RootEndpointWithoutGroupcast.with(ControllerBehavior), { id: "hub",
commissioning: { enabled: false }, controller: { adminFabricLabel: "Home Hub" },
subscriptions: { persistenceEnabled: false } })` → `node.env.load(FabricAuthority).defaultFabric(...)` →
`node.start()`; closes the node if startup throws.

Storage lands in `data/hub/` (e.g. `certificates.rootKeyPair` = the root private key, the most sensitive file).
Logs on first run: `Created new credentials`; later runs: `Loaded stored credentials` + `Rotated NOC for fabric 1`
(fresh controller NOC each run, same root/fabric).

**Planned layout** (create folders as needed): `src/core/` (device model + state store, no Matter imports),
`src/adapters/matter/` (only place importing matter.js), `src/api/` (REST + WS), `src/cli/` (commission, list
devices), `test/`.

**Dependencies:** `@matter/main` ^0.18.1; dev: `typescript` ^7, `tsx`, `@types/node` ^26.

---

## 6. matter.js 0.18 API notes (verified against the installed package and the official migration guide)

- 0.18 deprecated `CommissioningController` / `PairedNode`. New API: a controller is a **`ServerNode` with
  `ControllerBehavior`**; commissioned devices are **`ClientNode`s** in `serverNode.peers`.
  Guide: `docs/MIGRATION_CONTROLLER_018.md` in github.com/matter-js/matter.js.
- Imports: `@matter/main` re-exports `@matter/general` + `@matter/node` (+ datatypes) and auto-loads the Node.js
  platform. `FabricAuthority` comes from `@matter/main/protocol`. Other sub-paths: `@matter/main/clusters/*`,
  `behaviors/*`, `devices/*`, `endpoints/*`.
- Key mappings from the guide:
  - commission: `serverNode.peers.commission(opts)` (or discovered `clientNode.commission(opts)`)
  - get node: `serverNode.peers.get(fabric.addressOf(nodeId))`; list: `serverNode.peers.commissioned`
  - endpoints: `clientNode.endpoints` / `.endpoints.for(id)`; state: `stateOf(XxxClient)`;
    commands: `endpoint.act(a => a.get(XxxClient).cmd(req))` or `commandsOf(...)`
  - remove: `clientNode.decommission()`; discovery: `serverNode.peers.discover(opts)` / `peers.locate(opts)`
  - start/close: `serverNode.start()` / `serverNode.close()`; reset: `serverNode.erase()`
  - **Register listeners before `node.start()`**, or initial reports are missed.
  - Use the `Fabric` object returned by `defaultFabric()` (it rotates the NOC once per runtime).
- Env vars: `storage.path` (storage root), `runtime.signals` (matter.js SIGINT handling, default true).
- Re-verify anything else against the installed package before advising.

---

## 7. Lessons learned / gotchas

- **Tapo app setup is not Matter.** The plug was first added through the Tapo app's own system; it then sat in
  `CM=0` (commissioning window closed) with no Matter admin able to open a window, so PASE failed with
  "unreachable." Replugging didn't help (it counted as already set up). **Fix:** factory reset → add via Apple Home
  (a real Matter admin) → "Turn On Pairing Mode" → `CM=2` → pairing succeeded. TP-Link's forums confirm you must set
  up the P125M in the Matter controller app you want to use.
- **Debug commissioning windows with `dns-sd`** (built into macOS):
  `dns-sd -B _matterc._udp local.` (list commissionable devices), `dns-sd -L <instance> _matterc._udp local.`
  (shows TXT incl. `CM=`), `dns-sd -B _matter._tcp local.` (operational/fabric records).
- **`@matter/nodejs-shell` 0.18.0 bin bug:** its `matter-shell` bin points to `dist/cjs/app.js`, which isn't shipped
  (ESM only), so `npx matter-shell` 404s. Run `node node_modules/@matter/nodejs-shell/dist/esm/app.js` instead.
- **npm 11 `allow-scripts`:** native install scripts (BLE: `@stoprocent/noble`, `bleno`, `bluetooth-hci-socket`;
  `usb`; `serialport`; `fsevents`) are skipped unless approved (`npm approve-scripts`). Fine as long as no BLE is
  used.
- **TypeScript 7** no longer auto-includes `@types/*`; `"types": ["node"]` is required in tsconfig.
- **ESM + NodeNext:** relative imports must end in `.js` even for `.ts` files.
- matter.js now ships ESM only → project is `"type": "module"`.
- The user's **home directory had an accidental empty git repo** (no commits, no remotes); it was moved to the
  Trash. This repo now has its own `.git`. Watch for anything that would commit outside the project.
- Shell storage is `~/.matter/shell-0` (unencrypted keys; the shell is a dev tool only, per its README).
- **Logs are very noisy (DEBUG, with hex payloads).** matter.js redacts the IPK (`ipkValue: (redacted)`), but
  structured logging and a sane default level are part of Step 9.
- **Attestation warning on our hub:** `DclServiceUnavailable ... skipping PAA trust store, chain, and revocation
  checks`. Our controller has no `DclCertificateService`, so it does **not** fully verify devices are genuine
  certified hardware. The shell did (`Downloaded and stored 74 new certificates`) because it adds an
  `OtaProviderEndpoint`, which pulls in `DclBehavior`. See section 9.

---

## 8. Security responsibilities

Matter already handles device authentication and encryption (attestation, PASE, CASE, NOCs). **Don't reinvent it.**
The user's job:

- **Protect fabric storage** (`data/`): never committed (`.gitignore`), `chmod 700`, keep out of backups/sync and
  images by accident, consider this on the Jetson (e.g. `/var/lib/hub` via `HUB_DATA_DIR`). Whoever copies it can
  control every device, issue new NOCs, and remove other admins (e.g. Apple Home), silently.
- **Secure the local API:** auth token, localhost by default (or TLS).
- **Never log secrets:** key material, pairing/setup codes, API tokens. (Pairing codes are short-lived but still
  treat them like passwords; don't paste them in chats or logs.)
- A future `.env` (Step 8, API token) must be git-ignored; commit a `.env.example` instead.

---

## 9. Open to-dos

- Commit the Step 4 test result / this CLAUDE.md update if not yet committed.
- **Device support today (discussed after Step 9):** any Matter device can be *paired*; only the `onOff` ability
  is understood. Dimmable bulbs show on/off with `unsupported: ["levelControl"]`; contact sensors, blinds
  (`windowCovering`), locks (`doorLock`), thermostats, sensors appear with abilities `{}` and an `unsupported`
  list. Each new ability = core type + inspect read + translate rule (+ SUPPORTED_CLUSTERS) + command/API + tests.
  Contact-sensor trap: Matter BooleanState `true` usually means contact = **closed**. Locks are security-heavy
  (confirmation/PIN/audit for remote unlock). Cameras/doorbells: Matter 1.5 camera clusters (WebRTC) exist but
  matter.js support is unverified; the plan's RTSP/ONVIF camera adapter is the preferred path.
- **Step 10 in progress** (Jetson plan, discussion only unless the user asks to build). Topics: (1) running as a
  systemd service, (2) network/IPv6/mDNS checks on Linux, (3) Thread radio (RCP) + OpenThread Border Router,
  (4) Thread credentials for commissioning Thread devices (phone-first flow: the phone OS needs the hub's Thread
  network credentials).
- Before committing anything: `npm run check` (typecheck + lint + tests).
- The API now also skips WebSocket sends to clients that are no longer open (closed tab / dropped Wi-Fi), and
  reports the real port when started on port 0 (tests use this).
- Section 7 note superseded: matter.js logs are now quiet by default (`HUB_MATTER_LOG_LEVEL` to change).
- **Manual API test recipe** (run from the project folder, with `npm run dev` running in another terminal):
  `npx wscat -c ws://127.0.0.1:8787/events -H "Authorization: Bearer $(cat data/api-token)"` and
  `curl -H "Authorization: Bearer $(cat data/api-token)" -X POST -d '{"onOff":"toggle"}' http://127.0.0.1:8787/devices/matter:peer1:1/commands`.
  The one-off CLIs can't run while `npm run dev` holds the `data/` lock; the API replaces them.
- **API security notes:** binds 127.0.0.1 by default (set `HUB_API_HOST=0.0.0.0` only when the app needs LAN access,
  and then add TLS, since the token travels in clear over HTTP). Browsers can't set headers on WebSockets; the
  native mobile app can. Revisit if a web client is ever needed.
- matter.js hooks used in Step 7 (0.18.1): `node.env.get(ChangeNotificationService).change` (all attribute
  updates incl. peers), `peer.lifecycle.connectionStateChanged` (`NodeConnectionState`: Connected / Disconnected /
  Reconnecting / WaitingForDeviceDiscovery), `node.peers.added` / `.deleted` (EndpointContainer observables).
  Observables use `.on(fn)` / `.off(fn)`.
- Note: matter.js log output goes to **stdout** along with the CLI's own output (Step 9: logging).
- Testing tip: in zsh, `npm run set -- $args` does not word-split `$args`; quote separate arguments.
- **Storage:** matter.js uses its file key-value driver (`data/hub/driver.json`: kind file, type kv); one file per
  key, e.g. `nodes.peer1.endpoints.1.6.0` = peer1 → endpoint 1 → cluster 6 (OnOff) → attribute 0 (onOff).
  The hub has **no storage of its own yet**; the Device list is rebuilt from matter.js each time. User-facing
  data (custom device names, rooms, automations) will need its own store later (SQLite likely, ~Step 8).
- **Decision needed: full device attestation.** Enable matter.js's DCL certificate service (e.g. via
  `DclBehavior`; verify the exact 0.18 API in the installed package first) so the hub verifies devices are genuine.
  Trade-off to discuss with the user: it downloads the CSA's certificate list from the internet (on-network
  hub ↔ device traffic stays local; this is a separate download that can be cached). Security-relevant: without
  it, a fake device could pose as certified hardware.
- **Shell is no longer needed:** run `commission pair unpair 1` in the shell **first** (frees the plug's fabric
  slot), then delete `~/.matter/shell-0` and `~/Coding/home-automation/matter-playground`.
- Unanswered comprehension question to the user: why rotating the hub's NOC each run is useful while the root
  stays the same. (A related question, what proves the hub's identity on reconnect, was answered by Claude: its
  NOC signed by the fabric root; the pairing code is only for the first introduction.)
