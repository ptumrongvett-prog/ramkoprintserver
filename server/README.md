# Ramko Track relay

One small Node process on the LAN that gives every browser the two things it
cannot do on its own:

- **Print** — forwards ZPL/TSPL to a printer's raw port 9100, so `npm run dev`
  in any browser prints without the Tauri desktop app or Browser Print agent.
- **Share** — keeps serial counters, saved labels, and the audit trail in one
  central JSON file, so two operators printing at the same time never get the
  same barcode.
- **Parts** — a protected master parts catalog (`parts-master.json`) seeded from
  `server/seed/parts-master.csv`, editable from **Govern → Parts DB**.
- **Print operators** — short hashed print codes (`operators.json`) verified
  before Print; names go on PrintTrace. Manage under **Govern → Print operators**.

Zero dependencies, no Docker. For multi-station shops this process **is** the
master source of truth — every browser must link to it (Data & Print → Master
server URL) and lock the URL. Solo/dev with no URL still uses local counters.

## Run it

```bash
npm run relay
```

First run creates `server/relay.config.json` from the example — edit it to list
your printers, then restart. Output shows every URL the shop floor can use:

```
Ramko Track relay 1.0.0
    http://localhost:17777
    http://192.168.1.20:17777
  state    …/server/data/ramko-state.json
```

In the app: **Data & Print → Master server URL**, paste the URL, **Test
connection**, then (admin) **Lock master URL**. Shared serials turn on
automatically and cannot be toggled off while the URL is set.

Flags: `--port` `--host` `--config` `--state` `--parts` `--operators` `--token` `--force`.
Env: `RAMKO_RELAY_PORT`, `RAMKO_RELAY_HOST`, `RAMKO_RELAY_STATE`,
`RAMKO_RELAY_PARTS`, `RAMKO_RELAY_OPERATORS`, `RAMKO_RELAY_TOKEN`, `RAMKO_RELAY_CONFIG`.

Set `token` in the config (or `--token` / `RAMKO_RELAY_TOKEN`) to require
`Authorization: Bearer <token>` (or `X-Ramko-Token`) on every route except
`/health`. **Turn the token on before exposing the relay through any tunnel** —
especially `/parts*` and `/operators*`. `--parts` / `--operators` (or
`partsFile` / `operatorsFile`) override live paths (defaults beside the state
file → `parts-master.json` / `operators.json`).

## Endpoints

| Route | Body / query | Does |
|-------|--------------|------|
| `GET /health` | — | Liveness, version, state + parts + operators summary. Never requires the token. |
| `GET /printers` | — | Printers from `relay.config.json`. |
| `POST /print` | `{ payload, host, port }` or `{ payload, printer }` | Opens TCP, writes, returns `{ bytes, ms, target }`. |
| `POST /serial/allocate` | `{ counterId, count, step, start, by }` | Reserves a contiguous block, persists, returns `{ values, next }`. |
| `POST /serial/set` | `{ counterId, next, by }` | Seeds/rewinds a counter (recorded in the audit trail). |
| `GET /serial` | — | All counters. |
| `GET /templates` · `POST /templates` · `DELETE /templates?id=` | `{ id, name, doc }` | Shared label library. |
| `GET /parts` · `POST /parts` · `PUT /parts` · `PATCH /parts/:id` · `DELETE /parts/:id` | JSON rows | Master parts CRUD (`Cache-Control: no-store`). |
| `POST /parts/import` · `GET /parts/export` | `{ csv/text/rows, replace? }` / CSV | Merge or replace import; CSV download. |
| `GET /operators` · `POST /operators` · `PATCH /operators/:id` · `DELETE /operators/:id` | JSON rows | Print operators CRUD (no hashes returned). |
| `POST /operators/verify` | `{ code }` | `{ ok, id, name }` or 401 — used by the Print gate. |
| `GET /audit?limit=` · `POST /audit` | `{ entries: [...] }` | Recent audit ring in state.json + append to research JSONL. |
| `GET /audit/status` · `GET /audit/research` · `GET /audit/research/export` | filters / `format=` | Indefinite research archive (`data/audit/*.jsonl`). Soft size alert only — never auto-deletes. |
| `GET /state` | — | Whole serial/template file, for backup or debugging. |

Errors come back as `{ ok: false, error }` with a real status code. `/print`
always answers — connect, write, and idle each have a timeout, so a powered-off
printer returns "refused the connection" instead of hanging the request.

## The central file

`server/data/ramko-state.json` (gitignored, override with `--state`):

```json
{
  "version": 1,
  "updatedAt": "2026-07-24T18:20:31.004Z",
  "counters": {
    "shipping label::serial": {
      "next": 10432,
      "step": 1,
      "updatedAt": "2026-07-24T18:20:31.002Z",
      "lastBy": "station-a4f1"
    }
  },
  "templates": { "lib_m1x2": { "id": "lib_m1x2", "name": "Carton", "revision": 3, "doc": {} } },
  "audit": [{ "id": "au_…", "at": "…", "user": "…", "action": "print", "detail": "…" }]
}
```

### Research audit (indefinite)

Separate append-only files under `server/data/audit/` (default; override with `auditDir`):

| File | Role |
|------|------|
| `research.jsonl` | Active append target |
| `audit-YYYY.jsonl` | Yearly rotation (kept forever) |

Each event is one JSON line. When `auditKey` (or env `AUDIT_KEY` / `RAMKO_AUDIT_KEY`) is set — or when only `token` is set — payloads are **AES-256-GCM** encrypted; `id` + `at` stay in the clear for dedupe/rotation. Set a non-empty `token` before any Cloudflare/public tunnel so read/export requires Bearer auth. Soft limit `auditLimitBytes` (default 500MB) surfaces `warn` + `message` on `/health` and `/audit/status` — **never auto-deletes**. Back up the whole `audit/` folder with state + parts.

Optional **Google Sheets** backup (admin, Govern → Activity): the browser pulls decrypted research rows from these endpoints and appends them to a Sheet in the admin’s Google account. Sheets is not a serial source of truth — see STATUS.md.

Back it up like any other file — it is plain JSON and safe to copy while the
relay runs, because writes never modify it in place.

## Why serials can never repeat

Five layers, in order:

1. **One thread.** Node runs request handlers on a single thread, so the
   read-modify-write of a counter cannot be interleaved by another request.
2. **One writer queue.** Every mutation goes through a promise-chain mutex, so
   the *persist* half is serialized too — allocations can never write the file
   out of order.
3. **Atomic write.** Persist = write `.tmp` → `fsync` → `rename` over the real
   file. Rename is atomic, so a crash mid-write leaves the last good state, not
   a truncated file.
4. **Durable before the reply.** Allocation awaits the persist before answering.
   If you are holding numbers, those numbers are on disk.
5. **One relay per file.** A lock file (`ramko-state.json.lock`, pid + host)
   stops a second relay from opening the same state, because layers 1–3 only
   hold inside one process. A lock from a dead process on the same machine is
   reclaimed automatically; otherwise start with `--force`.

`npm run test:relay` proves it: 50 parallel allocations of 4 numbers each must
produce 200 unique, contiguous values.

## When the relay is down

Deliberately asymmetric, because the two failures are not equally bad:

- **Printing degrades.** The app falls back to the desktop app's direct socket,
  then USB serial, Browser Print, and finally a ZPL download. You get a warning,
  not a dead end.
- **Serials block.** With a master URL configured, an unreachable relay **stops
  the print** with `Nothing printed — master serial numbers unavailable`.
  Falling back to the local counter is precisely how two stations ship the same
  barcode. Clear the master URL (admin, unlocked) only for intentional
  single-station local counters.

## Limits

- **No TLS and no per-user auth.** The shared token is a LAN speed bump, not
  authentication. Keep the relay on a trusted network; put it behind a reverse
  proxy if you need HTTPS.
- **Single site.** One relay owns one state file. Two sites need two relays and
  distinct serial prefixes — there is no replication.
- **No high availability.** The relay is a single point of failure for shared
  serials by design; that is what makes them unique.
