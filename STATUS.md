# Ramko Track — Status & Handoff

| | |
|---|---|
| App | **Ramko Track** |
| Goal | Better alternative to **BarTender (Seagull Scientific)** — label design, barcodes, batch print, automation, traceability |
| Local path | `~/Documents/GitHub/Ramko-Track` |
| GitHub | `https://github.com/JohnCavazos1/Ramko-Track` |
| **Operator / admin how-to + tutorial** | **[USER-GUIDE.md](./USER-GUIDE.md)** — install, **upload when working** (GitHub Desktop), Build / Data & Print / Govern, master relay, Parts DB, training lessons + video script |
| UI standard | `RAMKO-UI-DEFAULTS.md` (kit copied into `src/styles/` + logo) |
| Full research plan | `PLAN.md` |
| Change log | `CHANGELOG.md` |
| Date of this note | **2026-07-25** |
| Leaving off | Real Zebra + Godex/TSC hardware validation, Windows `tauri:build` smoke, SQL/ODBC connectors, Drive `appDataFolder` encrypted full backup (phase 2). Export still squeezes overflowing text via `maxWidth` (chars kept, can look condensed). |
| Accountability | Local audit + optional **HTTP audit sync** + **master relay** (mandatory shared serials when URL set) + optional **Google Sheets** research-audit backup (admin). Password lock **on by default**; seeded users admin/peter/pear. SSO = authorize URL kickoff only. DB = HTTP/local CSV (not native ODBC). |

> **Training / how-to:** use **[USER-GUIDE.md](./USER-GUIDE.md)**. This STATUS file stays the source of truth for what’s done, what’s missing, and live tunnel URLs. Seed passwords are **not** published here.

---

## 2026-07-25 — Session log (worked / didn’t)

Live UI: **https://a1-ramko-ai-agent.web.app** · `data-ui-version` progressed through the day (currently **11+** in `index.html`). Detail for shipped features also in **[CHANGELOG.md](./CHANGELOG.md)**.

### Worked (shipped / verified)

- **Logo HARD RULE hardened** — `RAMKO-UI-DEFAULTS.md` + SAC (md folder / iCloud) now forbid downloading `ramko-logo.png`; copy only from `public/assets/ramko-logo.png`.
- **SAC HARD GATES** — canonical playbook (md folder) now has **HARD GATES — stop the first-try failures** (verify-before-done checklist from today's misses). Repo root `SUPER-APP-CREATION.md` is a stub that points there. **Local-first default:** deploy/public URL is optional how-to, not a required done step.
- **Text clipping fix** (`47f8d98`) — Konva was dropping the last character (`INPUT`→`INPU`, `WORDS`→`WORD`). Root cause: width measured at 100px then scaled; glyph rounding made the box too narrow, and a fixed Konva `width` hard-clips overflow. Fix: measure at real paint size; single-line text gets **no** fixed width.
- **Font catalog** (`7984f40`) then real **FontPicker** with live typeface previews, **29 fonts** (`632cbfa`). Closed control shows the active face; list rows render in their own typeface.
- **Admin seed rotated** via versioned one-shot (`028d64f` / `8c77242`, after failed first attempt `9afaf6e`) — `ADMIN_PASSWORD_ROTATION` force-sets only the `admin` hash to the current seed when the station is behind; other accounts untouched. Ask John / see `SEED_USERS` in `accessControl.ts` (not published here). Forgot-password restore still reseeds from those defaults.
- **OCR Select-all → one asset per word** (`b3cab4b`) — checklist/placer tokenize by whitespace; barcodes stay whole.
- **OCR checklist kind bulk** (`730de1c`) — changing Text/Barcode on any checked row updates **all** checked rows (value edits stay per-row).
- **Canvas multi-select Edit Selected** (`b68f510` / `8b62727`) — Bold / font / size / text (and other shared props) apply to **every** selected object; one undo step; live-site Playwright proof.
- Also today (see CHANGELOG): default shop pack + size folders, Smart OCR pipeline, cloud Controlled serials (Firestore), protected Sheet backup, Cut/Copy photo crop, blank-area paste, etc.

### Didn’t work / false starts / caveats

- **First admin password change looked deployed but login failed** — rotation only rewrote the hash if it matched known retired seeds; John’s stored hash didn’t match, so the seed update never applied. Fixed by versioned one-shot rotation (ignore prior hash).
- **Misread “select all words → bold/text applies to all”** as OCR checklist bulk-kind. Real ask was **canvas multi-select inspector**. OCR kind-bulk stayed as a separate useful feature; canvas fan-out shipped after the clarification.
- **Wrong first theory on missing “t”** — blamed OCR/box-width; real bug was Konva Text fixed-width truncation from scaled font metrics.
- **Export still squeezes** overflowing text via `maxWidth` — characters are not lost, but print can look condensed. Left alone on purpose.
- **Inter not bundled** — falls back to SF Pro / system. Some catalog faces are OS-specific (Windows-only names look identical on Mac).
- **Passwords live in browser `localStorage` per origin** — Firebase (`web.app`) and `localhost` are separate user stores; rotating the seed on prod does not change a local-dev login until that origin runs the rotation / reseed.

---

## Team accounts (no passwords in docs)

Seeded users for a fresh station: `admin`, `peter`, `pear` (SHA-256 hashed in browser storage). **Admin is a standing credential — it is not force-changed.** Designers are asked to pick their own password on first sign-in.

Default passwords are stored only in `SEED_USERS` in `src/lib/accessControl.ts` locally — ask John; not published in docs. Developers: see that seed array (do not copy secrets into STATUS / USER-GUIDE / README).

**Passwords accept words, not just digits:** 4–64 characters, any letters, numbers or common symbols (spaces allowed inside, not at the ends).

Sign-in lock defaults **ON**. Session required before print/design when lock is on.

**Admin changes anyone's password** under **Govern → Advanced → Login (this station) → Set a password**: pick the user (including yourself), type the new password twice, **Save password**. The account's current password is never required, and the change is written to the audit log. Changing your own password does not sign you out — use the new one at the next sign-in.

Everyone with a signed-in account, admins included, can also self-serve under **Change my password** in the same section — that form does ask for the current password.

**Locked out?** The sign-in screen has **Forgot password — restore default accounts**: it wipes the stored users and reseeds from `SEED_USERS` (locally added accounts are lost; templates and print history are untouched). Admins get the same action as **Govern → Advanced → Reset users to defaults**. No console commands needed.

Users live in `localStorage` under `ramko-track-users-v3`. The key was bumped from `v2` on 2026-07-24 so stations holding stale admin records reseed themselves on the next page load. Admin standing-password pushes use a versioned `ramko-track-admin-pw-rotation` flag: when the stored version is behind `ADMIN_PASSWORD_ROTATION`, only the `admin` hash is force-set to the current seed (other accounts stay intact). Once applied, a later intentional admin password change sticks until the rotation constant is bumped again.

### Master relay (John) — required for multi-station

1. On one host: `npm run relay` (state file: `server/data/ramko-state.json`).
2. Share the LAN URL (e.g. `http://192.168.1.20:17777`) with every station.
3. In the app: **Data & Print → Master server URL** (or Govern → Advanced) → paste URL → **Test connection**.
4. Admin: tick **Lock master URL** so operators cannot point elsewhere.
5. Once linked: shared serials are **forced ON**. Offline master **blocks** any print that needs a serial — never falls back to localStorage.

Verify two stations: two browser profiles (or two curls) calling `POST /serial/allocate` — numbers must be unique and contiguous. `npm run test:relay` proves 50 parallel allocations never duplicate.

### Google Sheets print trace (MasterDataBaseGH — off-Mac)

Durable, searchable print/user log lives in **[MasterDataBaseGH](https://docs.google.com/spreadsheets/d/1b1E0VExZasuc3SjXXxIo959sBi9zct2yvxQVqzkNC7M/edit)** (accessible as `it@ramko.com`). Sheet1 / Fastport are untouched.

| | |
|---|---|
| **Tabs** | **PrintTrace** (one row per print/login/`user_created`) · **Users** (roster upsert, no passwords) · **README_TRACE** (how to search) |
| **UI** | **Govern → Activity** → Connect Google · Sync now · **Open Sheet** |
| **Code** | `src/lib/googleSheetsAudit.ts` (browser queue + GIS) · `server/sheets-sync.mjs` (Mac relay via `gcloud`) |
| **Config** | `VITE_GOOGLE_CLIENT_ID` (optional SPA Connect — see `.env.example`) · relay `sheetsSync.enabled` (Mac auto-append) |
| **PrintTrace columns** | `event_id, printed_at, user, role, station, action, label_name, sku, part, serials, copies, printer, method, host, port, success, detail, job_id, batch_id, source` |
| **Users columns** | `username, role, created_at, created_by, active, source` — **never** passwords/PINs |
| **Live serials** | Relay `POST /serial/allocate` only — Sheets never allocates |

**How prints / new users get into the Sheet (zero per-user clicks):**

1. **Mac relay path (preferred):** `sheetsSync.enabled` in `relay.config.json` + `gcloud` logged in as `it@ramko.com`. Every `POST /audit` (prints, logins, `user_created`) appends to PrintTrace and upserts Users.
2. **Browser path:** admin Connect Google once (`VITE_GOOGLE_CLIENT_ID` set) → auto-sync on print / user create; queues while offline.

**ADHD search tips:** filter **serials** / **sku** / **user** / **printed_at** on PrintTrace; filter **success=FALSE** for failed prints; Users tab lists accounts from the moment they were created.

**Setup state (project `a1-ramko-ai-agent`, `it@ramko.com`):**

| Step | State |
|---|---|
| Google **Sheets API** enabled | done |
| Google **Drive API** enabled | done |
| OAuth consent screen / branding (`ramko track`, support `it@ramko.com`) | done |
| Relay → PrintTrace sync verified end-to-end | done |
| **OAuth Web client ID** | **manual — the one step left** |

**Optional SPA OAuth Client ID (Govern → Activity Connect button):**

There is no API for creating a standard Web OAuth client — Google only exposes
this in the Console, so it cannot be scripted. Everything else is already done:

1. [Clients](https://console.cloud.google.com/auth/clients?project=a1-ramko-ai-agent) → **Create OAuth client** → Application type **Web application** (name it e.g. `Ramko Track Web`).
2. **Authorized JavaScript origins** → Add: `http://localhost:1420`, `http://127.0.0.1:1420`, `https://a1-ramko-ai-agent.web.app`, `https://a1-ramko-ai-agent.firebaseapp.com` (+ any tunnel origin). Leave redirect URIs empty — GIS token flow does not use them.
3. **Create** → copy the **Client ID**, then:

   ```
   npm run set-google-client-id -- <paste-client-id>
   ```

   (writes it to the gitignored `.env`; rejects a pasted secret). Restart `npm run dev`. For the permanent site to include the client ID, also run `npm run deploy` after setting `.env`.
4. Admin → Govern → Activity → **Connect Google** (it@ramko.com) once.

Until the Client ID is set, Govern → Activity shows a "Connect requires setup"
hint instead of a live button — the Mac relay keeps logging to PrintTrace
regardless. Never commit `.env` or client secrets.

### Master parts database (protected)

Live editable catalog (Part # / Description / Customer) for Tesla, Honda, Subaru, BioRad, etc.

| | |
|---|---|
| **UI** | **Govern → Parts DB** (admin / designer only; sign-in required) |
| **Seed (committed)** | `server/seed/parts-master.csv` |
| **Live file (gitignored)** | `server/data/parts-master.json` on the relay host |
| **API** | `/parts*` on the relay — not in the static frontend bundle |

**Security model (all three layers):**

1. **App login** — Parts DB is hidden/blocked unless signed in with `parts` permission (admin + designer).
2. **Relay token** — set `token` in `server/relay.config.json` or `RAMKO_RELAY_TOKEN` / `--token` so `/parts*` returns **401** without `Authorization: Bearer …`. Enable this before any Cloudflare (or other) tunnel.
3. **Private relay host** — parts live only on the master machine. They are **not** searchable from the public internet; access needs the Master URL + token + app login. Do not publish an unauthenticated tunnel to `:17777`.

**Relay token:** lives only in gitignored `server/relay.config.json` (or `RAMKO_RELAY_TOKEN` / `--token`). Paste into **Data & Print → Master server → token** on every station. Rotate by editing that file and restarting `npm run relay`. Never publish tokens in docs or commits.

Parts are a normal shared data source (no Controlled checkout / serial rules). Offline master → UI shows blocked/stale; no silent local edit-as-truth.

### Upload when working (GitHub — John’s path)

Workflow: develop locally until it works → **commit + push** (GitHub Desktop or git) → **`npm run deploy`** to refresh the permanent Firebase UI. Push alone backs up code on GitHub; it does **not** update https://a1-ramko-ai-agent.web.app. Step-by-step: **[USER-GUIDE.md §2 → Upload when working](./USER-GUIDE.md)**.

### Permanent public UI (Firebase Hosting — share this)

| | |
|---|---|
| **App (permanent — share this)** | **https://a1-ramko-ai-agent.web.app** |
| Alias | `https://a1-ramko-ai-agent.firebaseapp.com` |
| Project | GCP / Firebase `a1-ramko-ai-agent` (`it@ramko.com`) |
| Config | `firebase.json` (SPA rewrite → `index.html`) · `.firebaserc` |
| Redeploy | `npm run deploy` (= `npm run build` + `firebase deploy --only hosting`) |

**Honest split:** permanent UI ≠ permanent relay. Serials, Parts DB, audit, Sheet sync, and browser network print still need **`npm run relay` on the Mac** (or a later hosted relay) with a reachable Master URL + token for remote stations. Token is gitignored (`server/relay.config.json`); after rotate, restart relay and update every station.

Optional build-time `.env` (gitignored): `VITE_GOOGLE_CLIENT_ID`, `VITE_MASTER_URL` — see `.env.example`. Leave unset if OAuth/relay URL not ready; Mac `sheetsSync` does not need the SPA client ID. Add Firebase origins to the OAuth client when using Govern → Connect Google: `https://a1-ramko-ai-agent.web.app`, `https://a1-ramko-ai-agent.firebaseapp.com`.

Local defaults: Vite `http://127.0.0.1:1420` · relay `http://127.0.0.1:17777`.

**Optional temporary tunnel (HMR demos only):** `npm run web:tunnel` → Cloudflare quick tunnel → Vite; dies when Mac sleeps. Prefer the permanent web.app URL for sharing. Optional second tunnel for relay: `cloudflared tunnel --url http://localhost:17777`.

---

## 1. Why this exists (from research)

BarTender is strong technically. People leave because of:

1. **Printer-based licensing** (replace a printer → lock / week wait)
2. **Support held behind maintenance contracts**
3. **Forced perpetual → subscription** migration + price shock

**Wedge:** fair licensing (never printer-locked), local-first, Windows + Web, **traceability-first** (“Track”).

Competitors mapped: Loftware NiceLabel, TEKLYNX, ZebraDesigner, indie OSS (Konva + bwip-js wave). Whitespace = modern mid-market tool with automation + print log without enterprise pricing.

See **`PLAN.md`** for editions/pricing, architecture thesis, and phased roadmap.

---

## 2. What we decided

| Decision | Choice |
|---|---|
| Name | **Ramko Track** (not Ramkk) |
| Platforms | **Web + Windows desktop** (Tauri v2 shell) |
| Stack | React + TypeScript + Vite 5 · Konva · bwip-js · pdf-lib · xlsx · Tauri (Rust) |
| Printer language (v1) | **ZPL** (Zebra-class); **TSPL** v1 (Godex/TSC); DPI default **203** |
| UI | Must follow **RAMKO-UI-DEFAULTS** — Light / Brand, tokens only, official logo |
| Licensing story | No printer-based lock; templates = open JSON |

---

## 3. Where the code lives

```
~/Documents/GitHub/Ramko-Track/
├── PLAN.md                 # Deep research + original roadmap
├── STATUS.md               # THIS FILE — progress + handoff
├── USER-GUIDE.md           # Operator/admin how-to + training tutorial
├── CHANGELOG.md            # Session-level what shipped
├── README.md               # How to run + feature summary
├── RAMKO-UI-DEFAULTS.md    # UI standard (copied from ramko-ui kit)
├── package.json
├── index.html
├── public/
│   ├── assets/ramko-logo.png
│   ├── sample-batch.csv
│   └── favicon.svg
├── src/
│   ├── App.tsx / App.css / main.tsx / index.css
│   ├── styles/             # tokens.css, base.css, components.css (from kit)
│   ├── types/label.ts      # Label document model (incl. datetime)
│   ├── components/
│   │   ├── LabelCanvas.tsx     # Konva stage, transformer, inline editor
│   │   ├── BarcodeImage.tsx
│   │   ├── BarcodePicker.tsx   # Categorized symbology modal + live preview
│   │   ├── Inspector.tsx       # Edit selected first; pre-flight + GS1 hooks
│   │   ├── BatchPrintPanel.tsx # CSV/Excel, ZPL/TSPL/PDF batch, watch, TCP
│   │   ├── TemplateGallery.tsx # Starter templates
│   │   ├── LayersPanel.tsx     # Layer list + z-order
│   │   ├── CanvasToolbar.tsx   # Add tools, undo, zoom, snap/grid
│   │   ├── ContextMenu.tsx     # Right-click add/paste/duplicate
│   │   ├── Gs1Helper.tsx       # GS1 AI builder
│   │   └── DesignRibbon.tsx    # (unused in main layout; optional future)
│   └── lib/
│       ├── barcodeCatalog.ts, barcode.ts, zpl.ts, zplImage.ts, tspl.ts
│       ├── csv.ts, excel.ts, exportLabel.ts, print.ts, printLog.ts
│       ├── datetime.ts, gs1.ts, preflight.ts, templates.ts
│       ├── defaults.ts, applyStock.ts, zebraStocks.ts, history.ts, align.ts
│       ├── theme.ts, units.ts, resolve.ts, serial.ts, serialCounters.ts, automation.ts
│       └── relay.ts        # Central server client (LAN print + shared serials)
├── server/                 # Optional zero-dep relay: :9100 print + central JSON state
│   ├── relay.mjs, store.mjs, parts-store.mjs, tcp.mjs, relay.config.example.json, README.md
│   ├── seed/parts-master.csv   # Committed master parts seed
│   └── data/                   # Runtime (gitignored): ramko-state.json, parts-master.json
└── src-tauri/              # Desktop: TCP print, watch folder, REST print API, Rust ZPL
```

---

## 4. How to run

```bash
cd ~/Documents/GitHub/Ramko-Track
npm install
npm run dev          # http://localhost:1420
```

Desktop (TCP print / watch folder / REST API):

```bash
npm run tauri:dev
```

Master relay (browser :9100 print + one serial counter for every station):

```bash
npm run relay        # then Data & Print → Master server URL → paste + lock (admin)
```

Web day-to-day (design + templates, no Tauri): `npm run dev` alone is enough.
Templates live in browser `localStorage`. For shared templates / browser network print /
central serials, also run `npm run relay`. Import a BarTender pack with
**Save all as Ramko templates** (Import zip picker) or **Govern → Saved labels →
Import BarTender zip → Ramko templates**.

Production build check:

```bash
npm run build
npm run smoke        # headless unit smoke
npm run test:relay   # boots a relay, proves 50 parallel allocations never duplicate
```

### Dev gotchas

| Symptom | Fix |
|---|---|
| White screen after theme work | `rm -rf node_modules/.vite && npm run dev` |
| UI changes not visible | Port **1420** may be an old process — kill it and restart dev server |
| TCP / watch / API missing | Use **`npm run tauri:dev`**, or run **`npm run relay`** for browser network print |
| Relay won't start: "already owns" | Another relay holds the state file — stop it, or `npm run relay -- --force` if it crashed |
| Print blocked on serial numbers | Master is linked and unreachable — by design; never use local counters when master is set |
| Login asks to change password | A designer seed (peter/pear) — set a new one (word or number, 4–64 chars). `admin` never gets this prompt |
| “Wrong user or password” for admin | Refresh once (the `users-v3` bump reseeds). Still stuck → **Forgot password — restore default accounts** on the sign-in screen; ask John for the current admin seed |

---

## 5. What we built (done so far)

### 5.1 Research & planning
- [x] BarTender editions/pricing/pain points research
- [x] Competitor landscape
- [x] Tech stack validation (bwip-js, Konva, Tauri, Zebra Browser Print, ZPL)
- [x] Wrote `PLAN.md` with MVP → Automation → Enterprise → compliance phases

### 5.2 App scaffold (Phase 0 → Phase 2)
- [x] Vite + React + TypeScript app
- [x] Tauri v2 shell (`com.ramko.track`) with larger default window
- [x] Label JSON document model (`version: 1`)
- [x] mm-precise Konva WYSIWYG canvas (drag / resize / rotate)
- [x] **Zebra + Avery/sheet stock presets** + custom mm/in + swap W↔H
- [x] Elements: **text, rect, line, barcode, image, datetime**
- [x] Barcodes via **bwip-js** + categorized **Select Bar Code** picker
- [x] Expanded symbologies + corrected ZPL mapping (TS + Rust)
- [x] `{{field}}` variables + sample data + **Data fields** insert panel
- [x] **Serialization** (`{{serial}}` auto-increment) + **durable counter** (`ramko-track-serial-counters-v1`, never re-issues after print)
- [x] **Date/time** element (format tokens + optional source field)
- [x] Export **PNG** + exact-size **PDF** (single + batch)
- [x] **CSV** + **Excel** batch load + row preview
- [x] **ZPL** download (incl. image ^GFA) single/batch
- [x] **TSPL** download batch (Godex/TSC v1)
- [x] Zebra **Browser Print** hook (web)
- [x] **TCP :9100**, **watch folder** (processed/ or **keep-in-place**), **REST print API** (Tauri)
- [x] Print-time operator form + custom prompts
- [x] **Print log + reprint** (localStorage)
- [x] Save/load `.ramko.json` templates
- [x] **Undo / redo**, align, rotate 90°, z-order, snap/grid/rulers, zoom 50–400%
- [x] Text bold/italic/underline + font picker
- [x] **Barcode pre-flight** + **GS1 AI builder**
- [x] Sample CSV at `/sample-batch.csv`

### 5.3 Designer UX (BarTender-style session)
- [x] **Build** vs **Data & Print** tabs — canvas-first
- [x] **Template gallery** (product, shipping, GS1, Avery, blank) + **My Ramko templates** (library / imported BarTender packs)
- [x] **Import zip → Save all as Ramko templates** (idempotent path ids, localStorage + relay `/templates`)
- [x] **Layers panel** — select, z-order, edit from list
- [x] **Canvas toolbar** — add barcode/text/box/image, duplicate/paste/delete
- [x] **Context menu** — create at cursor, clipboard actions
- [x] **Live assets** — click text/barcode/QR to edit; **inline editor** on canvas; drag move; resize via Konva **Transformer**
- [x] **Full-bleed border fix** — outline no longer blocks hit-testing on barcodes (see §8)

### 5.4 Ramko UI integration
- [x] Kit tokens/components + logo
- [x] Light / Brand (`localStorage` `ramko-theme`; legacy `dark` migrates to `brand`)
- [x] Token-driven layout CSS (no decorative green gradients)

---

## 6. What works when you click around

1. Open `http://localhost:1420` (fresh dev server on port 1420)
2. **Build** tab: pick a template, use layers, add elements from toolbar or right-click canvas
3. Click a **barcode or text** → inline editor + inspector **Edit selected**; drag to move; corner handles to resize
4. **Data & Print** tab: CSV/Excel, operator fields, ZPL/TSPL/PDF batch, GS1 helper, watch/TCP (desktop)
5. Top bar: New, Save, Open, PNG, PDF; theme switcher

---

## 7. What’s NOT done (backlog)

**Full BarTender gap list:** see **[BARTENDER-GAP.md](./BARTENDER-GAP.md)** (Starter → Automation → Enterprise).

### P0 — Production gates
1. **Test on a real Zebra** (ZPL coords/DPI)
2. **Windows** `tauri:build` smoke test
3. **Test TSPL** on Godex/TSC hardware

### P1 — Phase 2 automation
4. SQL/ODBC / Google Sheets connectors
5. EPL emitter; serial/USB / WebBluetooth paths
6. TSPL images / richer font sizing
7. Richer print-time forms (vs BarTender form designer)

### P2 — Designer polish
8. ~~Multi-select + align to selection~~ **Done** (Shift+click, ⌘A, multi-drag, align toolbar)
9. Table element; text auto-fit
10. `.ramko` zip package
11. Wire or remove unused **DesignRibbon**
12. Intelligent-Template–lite (conditional objects / rules)

### P3 — Enterprise / Track
13. ~~Local library + audit + intelligent rules + ERP HTTP + automation + print queue~~ **Done (Govern)**
14. ~~UDI / GHS packs + local Track & Trace ledger + popular thermal printer catalog~~ **Done** — still missing SSO, shared SQL, Print Portal, RFID, official GHS UN artwork, FDA GUDID API submit
15. Cloud/SSO Print Portal + hosted inventory T&T (only if buyers need)

---

## 8. Known issues / gotchas

| Issue | Notes |
|---|---|
| Full-bleed border “stole” scale | **Fixed:** border drawn behind; `listening={false}` until selected in Layers |
| Stale Vite on 1420 | Old bundle → click-edit/resize fixes missing; restart dev server |
| White screen / theme.js | Clear `node_modules/.vite` |
| Node engine | Node 20.18; Vite **5.4** |
| TCP/watch/API in browser only | Need Tauri |
| No real printer verified | ZPL/TSPL generated, not hardware-validated — do not demo live print until TCP/OS driver works on your Zebra |
| Zebra `.exe` drivers | EULA-gated on zebra.com — app links to official pages only; run `./scripts/check-zebra-links.sh` |
| Login / lock | Lock defaults ON; seeded `admin` / `peter` / `pear` (passwords only in `SEED_USERS` / ask John — not published in docs). Lost password → sign-in screen has **Forgot password — restore default accounts**; admins set any password in **Govern → Advanced**. Admin standing-seed pushes use `ADMIN_PASSWORD_ROTATION` (versioned one-shot) |
| Passwords per origin | `localStorage` users are **per browser origin** — https://a1-ramko-ai-agent.web.app ≠ `localhost:1420` |
| Export text squeeze | PNG/PDF/export can still condense overflowing runs via `maxWidth` (chars kept). Canvas single-line clipping fixed 2026-07-25 |
| Font catalog | Inter not bundled (system fallback). Windows-only faces look identical on Mac |
| Accountability scope | Print/reprint write Govern audit; serials when master-linked live in `ramko-state.json` on the relay |
| Some symbologies → ZPL fallback | Unsupported natives may emit ^BC Code128 of resolved text |
| Italic/underline in ZPL | Preview/PNG/PDF only |
| Date/time in Rust ZPL | UTC when no source field |

---

## 9. Phase map (vs PLAN.md)

| Phase | Intent | Status |
|---|---|---|
| **0** Scaffold + model + PNG/PDF | Done | ✅ |
| **1** MVP designer + CSV merge | Done | ✅ |
| **2** ZPL + automation | Mostly done | 🟡 (TSPL, watch keep, API, log; SQL/EPL out) |
| **3** Enterprise mgmt | Not started | ⬜ |
| **4** GS1/UDI/GHS / RFID | Started | 🟡 (GS1 AI + pre-flight in) |
| **UI kit** | Done | ✅ |
| **Designer UX** (templates, layers, inline edit) | Done | ✅ |

---

## 10. Key technical notes for the next agent

- **Label model:** `src/types/label.ts` — bump `version` if breaking.
- **Selection / edit focus:** `App.tsx` — `selectedId`, `editFocusKey`, `requestEditFocus`, `selectAndEdit`.
- **Canvas hit order:** `LabelCanvas.tsx` — `isFullBleedBorder()`, `renderOrder()`; border rect at back, non-interactive unless selected.
- **Transformer:** `onTransformEnd` on shapes + `BarcodeImage`; QR/DataMatrix use `keepRatio` on Transformer.
- **One render path:** `exportLabel.ts` for PNG/PDF; `zpl.ts` / `tspl.ts` for printers.
- **Tauri:** `send_raw_tcp`, watch folder, print API — `src-tauri/permissions/ramko.toml`.
- **UI rule:** no hardcoded hex in component CSS; use tokens / kit classes.

---

## 11. Suggested first commands next session

```bash
cd ~/Documents/GitHub/Ramko-Track
npm run dev
# Real Zebra IP print, Windows tauri:build, TSPL on Godex/TSC
```

**Handoff one-liner:**  
*Ramko Track has a canvas-first Build/Data UI, templates, layers, inline barcode/text edit, Avery stocks, datetime, pre-flight, GS1 AI, TSPL, and watch keep-in-place — border hit-testing fixed for resize; next: hardware validation + Windows build + SQL.*
