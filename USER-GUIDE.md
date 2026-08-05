# Ramko Track — User Guide & Tutorial

**Who this is for:** shop-floor operators, designers, and admins.  
**Handoff / backlog truth:** see **[STATUS.md](./STATUS.md)** (what’s done, missing, live URLs).  
**Dev / print deep dives:** [README.md](./README.md) · [THERMAL-PRINT.md](./THERMAL-PRINT.md) · [server/README.md](./server/README.md)

---

## 1. What Ramko Track is

Ramko Track is a **BarTender-style label design and print** app for Windows desktop and the web:

- **Design** labels on a mm-precise canvas (text, boxes, lines, images, barcodes, date/time)
- **Print** to Zebra-class (ZPL) and Godex/TSC (TSPL) thermals, or save **PDF** for any OS printer
- **Local-first** — templates and counters work in the browser with no server
- **Optional central master** — one always-on relay (`npm run relay`) for shared templates, never-duplicate sequential barcodes, audit, network print from any browser, and the master parts catalog

It is **not** BarTender. There is no Seagull license, no printer-locked activation, and no claim of full Automation/Enterprise parity. Gaps are listed in **[BARTENDER-GAP.md](./BARTENDER-GAP.md)**.

---

## 2. Install & run

```bash
cd ~/Documents/GitHub/Ramko-Track
npm install
npm run dev          # web UI → http://localhost:1420
```

| Command | Use when |
|---|---|
| `npm run dev` | Day-to-day design + templates in the browser |
| `npm run tauri:dev` | Desktop app — OS/Zebra drivers, watch folder, REST print API, direct TCP |
| `npm run relay` | Master station — shared serials, templates, audit, browser → `:9100` print, Parts DB |
| `npm run deploy` / `npm run deploy:web` | **Publish the permanent UI** to Firebase Hosting (`dist/` → web.app) |
| `npm run web:tunnel` | Temporary public UI link (Cloudflare → Vite; dies when Mac sleeps) — prefer permanent URL below |
| `npm run build` | Production web build (also runs inside `deploy`) |
| `npm run smoke` / `npm run test:relay` | Headless checks (relay proves parallel serials never duplicate) |

**Web day-to-day:** `npm run dev` alone is enough.  
**Multi-station / never-repeat barcodes / browser network print:** also run `npm run relay` on one host and paste its URL under **Data & Print → Master server URL**.

### Permanent public site (Firebase — share this)

| | |
|---|---|
| **Permanent UI URL** | **https://a1-ramko-ai-agent.web.app** |
| Also | `https://a1-ramko-ai-agent.firebaseapp.com` |
| GCP / Firebase project | `a1-ramko-ai-agent` (`it@ramko.com`) |

This hosts the **UI only** (design, templates, login). It does **not** replace the Mac master/relay.

**Still needs the Mac (or a later permanent relay):**

- Shared serial allocation, Parts DB, audit, browser → `:9100` print
- Google Sheet PrintTrace auto-append via relay `sheetsSync` + `gcloud`
- Remote users must paste a **reachable Master server URL + token** in the app (token lives in gitignored `server/relay.config.json` — rotate = edit file + restart relay + update stations)

### Upload when working (GitHub + redeploy)

John’s path: **develop locally until it works → upload → redeploy the permanent site**.

1. **Develop locally** — `npm run dev` (and desktop / relay as needed) until the change works.
2. **Commit + push** with **GitHub Desktop** (or `git`) — backs up source on GitHub.
3. **Redeploy the permanent UI** (from this Mac, logged into Firebase / gcloud as `it@ramko.com`):

```bash
cd ~/Documents/GitHub/Ramko-Track
npm run deploy
```

That runs `npm run build` then `firebase deploy --only hosting` of `dist/`. Hard-refresh the browser if you still see an old build.

4. **What push alone does *not* do:** update https://a1-ramko-ai-agent.web.app — you need step 3 (`npm run deploy`).
5. Optional env at build time (gitignored `.env`): `VITE_GOOGLE_CLIENT_ID`, `VITE_MASTER_URL` — see `.env.example`. Leave unset unless you have a reachable relay URL / OAuth client ready; Mac sheets sync does not need the SPA client ID.

---

## 3. Sign-in & passwords

Login lock is **on by default**. Default station accounts are set by your admin; ask them for credentials. Do not publish passwords in shared docs.

Seeded account names (roles only — no passwords here):

| User | Role | First sign-in |
|---|---|---|
| `admin` | full (design, print, govern, users, parts) | signs straight in |
| `peter` | designer + print + parts | **must set a new password** |
| `pear` | designer + print + parts | **must set a new password** |

- Passwords may be **words or numbers** (4–64 characters; letters, numbers, common symbols; spaces OK inside, not at the ends).
- **Admin resets anyone’s password** under **Govern → Advanced → Login → Set a password** (current password not required; audited).
- Anyone signed in can use **Change my password** (asks for current password).
- **Locked out?** Sign-in screen → **Forgot password — restore default accounts** (or admin: **Govern → Advanced → Reset users to defaults**). Locally added accounts are wiped; templates and print history stay.

Users are stored in browser `localStorage` (`ramko-track-users-v3`).

---

## 4. Workspace map (what operators & admins use)

### Build tab — design

| Feature | What to know |
|---|---|
| Canvas | Drag to move; corner handles to scale/rotate; **Delete** key removes selection |
| Select | Click one · **Shift+click** add · drag empty area = **marquee** · **⌘A / Ctrl+A** select all |
| Red group outline | Selected items (single or multi) show a clear **red** selection frame |
| Edit text / barcode | **Double-click** opens the on-canvas editor (Escape closes). Sparse text uses a **tight hit box** so empty width doesn’t steal clicks |
| Size (mm) | Inspector **Size (mm)** updates when you scale; values round cleanly after transform |
| Barcodes | Square codes (QR / DataMatrix) keep aspect ratio; linear codes (Code128, etc.) stretch width freely |
| Templates | Stock starters + **My template folders** (imported packs grouped **by label size**) |
| BarTender zip | **Import zip into a folder** / **Save all as Ramko templates** — path/folder names like `4x6/` set size when the file has no size (**size-first packs**) |
| Layers / toolbar | Z-order, undo/redo, zoom, snap/grid, add barcode/text/box/image |

### Data & Print tab — jobs

| Feature | What to know |
|---|---|
| How to print | **Network** (IP `:9100`) · **Installed OS / Zebra driver** (desktop/Tauri only) · **Zebra Browser Print** · **Save PDF** |
| ZT510 | Catalog default / soft-selected when the OS or relay name matches ZT510 |
| Master server URL | Link every station to the relay; admin can **Lock master URL** |
| Serialization | Off = **static** barcode text / `{{fields}}`. On = **sequential**, durable, never re-issues after print |
| Relay print | Tick **Print through the relay** so browsers print without Tauri |
| Batch | CSV / Excel rows, operator lot/qty, ZPL/TSPL/PDF batch, GS1 helper, watch folder (desktop) |

### Govern tab — library & admin

| Area | What to know |
|---|---|
| Saved labels | Upload as **Shared / open** or **Controlled / sequential** (admin only for Controlled) |
| Shared / open | Anyone can open; no exclusive lock; local serials OK offline |
| Controlled / sequential | Always from server · **exclusive checkout** while editing · sequential numbers never repeat · offline sequential print **blocked** |
| Master sources refresh | Auto-pulls Shared / Controlled from the master ~every 25s (and on tab focus) while the app is open — no click needed. **Pull shared labels** is still there for an instant refresh |
| FS01 templates | Host PC (running Vite) scans `\\FS01\production\RamkoPrintServer\templates` for `.ramko.json` and syncs into each browser’s library (~60s / on focus). Friend PCs need **no** UNC map — only reach the host UI. Button: **Sync FS01**. Save labels as `.ramko.json` to that share for others to pick up |
| Controlled serials | On **Save template**, tick **Controlled serials** (needs Auto-increment + Master URL). Every station then gets the next cloud number — no duplicate barcodes. Or Govern → upload as Controlled |
| Research / print trace | **Admin only** — top bar **Open print log Sheet**, or Govern → Activity. Durable **Google Sheet** (MasterDataBaseGH → **PrintTrace** / **Users**). Connect Google once. **Controlled serials** live in the **cloud** (Firestore) — no Mac required; they never repeat across stations. |
| Users / passwords | Advanced → Login: **Add user**, set password, reset defaults. Passwords never go to the Sheet. |
| Parts DB | Live Part # / Description / Customer catalog on the relay (admin + designer). Needs Master URL |
| Print operators | Central short print codes on the relay (`operators.json`). **Not** the browser Sign-in accounts. Everyone on the LAN shares one list; Print asks for a code and logs the operator name to PrintTrace |

---

## 5. Master relay & tracker file

On the master host:

```bash
npm run relay
```

| | |
|---|---|
| State file | `server/data/ramko-state.json` (gitignored) |
| Lock file | `server/data/ramko-state.json.lock` — one relay owns one state file |
| Parts live file | `server/data/parts-master.json` (gitignored), seeded from `server/seed/parts-master.csv` |
| Print operators | `server/data/operators.json` (gitignored) — hashed print codes only; seeded Line 1/2 + QC on first relay start |
| Research audit | `server/data/audit/*.jsonl` (gitignored) — append-only login/print archive; separate from serials/parts |
| Default port | `17777` |

**Back up `ramko-state.json`**, `parts-master.json`, and the whole **`server/data/audit/`** folder. Set a relay `token` before any public tunnel; optional `auditKey` encrypts research events at rest (AES-GCM). Soft disk-size alerts appear in Govern for admins — nothing is auto-deleted.

**Off-Mac print log (ADHD path):**

1. **Admin** → **Open print log Sheet** (top bar, or Govern header / Activity) → MasterDataBaseGH opens in a new tab → **PrintTrace** (or **README_TRACE** for help).
2. Search: filter **serials** / **user** / **sku** / date on the header row. One row = one print (failures kept: `success`).
3. **Add user** in Govern → Advanced → they show up on the **Users** tab automatically (no password in Sheet). Their later prints appear on PrintTrace with no extra setup.

Admin one-time: keep `npm run relay` with `sheetsSync.enabled` (uses `gcloud` as `it@ramko.com`) — **this is live today** and needs no Google sign-in in the app. The in-app **Connect Google** button is an optional extra; it stays greyed out with a "Connect requires setup" hint until an OAuth Web client ID is created and applied with `npm run set-google-client-id -- <id>` (see STATUS.md). Serials stay on the Mac relay either way.

**Always-on host:** the Mac (or PC) running the relay must stay up for Controlled serials, Parts DB, and print-operator verify. Sleep / crash / tunnel death = stations cannot allocate Controlled numbers or print (code gate blocks).

In the app: **Data & Print → Master server URL** → paste → **Test connection** → admin ticks **Lock master URL**.

---

## 6. Hosted tunnels (temporary share)

Live tunnel URLs (when published) are listed in **STATUS.md** — they change when the tunnel restarts.

| Reality | What to do |
|---|---|
| Chrome may show a **“deceptive site”** warning on `*.trycloudflare.com` | Expected for quick tunnels; use **Details → visit** only if you trust the host, or prefer a company domain |
| Shorteners often block trycloudflare | Share the **full** URL |
| Mac sleep kills the tunnel | Keep the host awake (`caffeinate` or Energy settings); prefer a always-on machine |
| Production | Prefer a **company domain** / named Cloudflare tunnel / Vercel — not a disposable quick tunnel |
| Public UI ≠ shop printers | The UI can be public; `:9100` printers still need a **reachable relay** on the LAN (or a second tunnel to the relay) |

```bash
npm run web:tunnel
# optional second terminal:
cloudflared tunnel --url http://localhost:17777
```

---

## 7. Parts master database

**Status (2026-07-24):** shipped in-repo — relay `/parts*` + **Govern → Parts DB**.

- Spreadsheet-like editor: search, add/edit/delete, CSV import/export/paste
- Refreshes about every 30s and on window focus
- Offline / unreachable master → UI shows blocked/stale; **no silent local “truth”**
- Catalog is **not** baked into the static web bundle
- Before any public tunnel to the relay: set a **relay token** (`server/relay.config.json` / `--token`) so `/parts*` requires auth

Roles with access: **admin** and **designer** (not operator/viewer).

---

## 8. What NOT to do

1. **Don’t `git stash drop` (or discard) work you haven’t pushed** — label/serial work is hard to reconstruct; commit or push WIP branches.
2. **Don’t run two relays on the same `ramko-state.json`** — breaks serial safety. Stop the other process, or only use `npm run relay -- --force` if the previous relay crashed and left a stale lock.
3. **Don’t rely on local serial fallback for Controlled templates** — Controlled numbers come from the **cloud**. If the cloud is unreachable, print is **blocked** on purpose. Forcing a local counter can create **duplicate barcodes**.
4. **Mac relay is optional** — only needed for raw LAN printer forwarding, not for serial uniqueness.
4. **Don’t expose an unauthenticated relay tunnel** — especially `/parts*` (customer catalog).
5. **Don’t demo live print on unvalidated hardware** as “proven” — ZPL/TSPL are generated; real Zebra/Godex validation is still a backlog item (see STATUS).

---

## 9. Tutorial — numbered lessons (training / video)

Total ~**41 minutes** if you run every lesson. Skip 5–6 and 9–10 for pure operator print training.

### Lesson 1 — Sign in *(2 min)*

1. Open the app (`npm run dev` → http://localhost:1420, or the shared URL / desktop app).
2. Sign in with credentials from your admin (`admin`, or `peter` / `pear` and complete the forced password change).
3. Point out the top tabs: **Build**, **Data & Print**, **Govern**.

### Lesson 2 — Open or create a label *(5 min)*

1. The **default shop pack loads by itself** on first launch — size folders
   (`1x0.5`, `2x1`, `4x2`, `4x3`, `4x6`…) appear under **Template library**
   with no import step.
2. **Build → Shop templates** → size groups start **collapsed**; click a size
   dropdown to see its labels. **Default templates** (blanks like Product 4×2)
   are expanded below, with a **Show / Hide** toggle that remembers your choice.
3. Or open **Template library** → expand a size folder → pick a label.
4. Show label size / stock in the inspector.

### Lesson 3 — Edit text & barcodes *(5 min)*

1. Single-click to select; **double-click** text or barcode to edit values.
2. Add a barcode from the toolbar → **Select Bar Code** → pick Code128 vs QR.
3. Show square QR keeping ratio vs linear barcode stretching.
4. Insert a `{{field}}` from Data fields if useful.

### Lesson 4 — Multi-select / scale *(3 min)*

1. Drag empty canvas for **marquee**; note **red** outlines on the group.
2. Move the group; scale with handles; confirm Inspector **Size (mm)** updates.
3. Delete one item with the Delete key; undo.

### Lesson 5 — Import BarTender zip / folders *(5 min)*

1. **Build → Import into a folder** (or Govern → Saved labels → Import BarTender zip).
2. The zip's own size folders (`1x0.5/`, `4x2/`…) become library folders
   automatically — same layout as Finder. "Import here…" on one folder keeps
   everything in that folder instead.
3. Open one template; sizes come from each file's embedded `<TemplateSize>`
   (folder name is the fallback).

### Lesson 6 — Connect Master server *(3 min)*

1. On the host: `npm run relay` — copy the LAN URL.
2. **Data & Print → Master server URL** → paste → **Test connection**.
3. Admin: **Lock master URL**.
4. Show green “connected” vs blocked when relay is stopped.

### Lesson 7 — Static vs sequential barcodes *(5 min)*

1. **Serialization** off → barcode text is **static** (typed value / merge fields).
2. Turn on **Auto-increment** → show “Next number to print”; print once (or PDF) and show the counter advanced.
3. For a **Controlled** template: emphasize numbers come from the **cloud** and **never repeat**; no Mac required; offline cloud = blocked.

### Lesson 8 — Print network / OS / PDF *(5 min)*

1. **How to print → Network** — set printer IP (shop example often `10.6.0.22`), port 9100, Print (relay or browser bridge).
2. **Installed OS / Zebra driver** — only in `npm run tauri:dev`; Refresh OS printers; soft-select ZT510.
3. **Save PDF** — open the PDF; explain any OS printer can print it.
4. Call out readiness chip (ok vs blocked).

### Lesson 9 — Save Shared vs Controlled template *(5 min)*

1. **Govern → Saved labels** → upload current label.
2. Choose **Shared / open** — anyone opens; no lock.
3. As admin, upload (or explain) **Controlled / sequential** — exclusive edit, server serials.
4. Open Controlled from another profile → show read-only / checkout behavior.

### Lesson 10 — Admin: users & passwords *(3 min)*

1. **Govern → Advanced → Login** → Set a password for `peter`.
2. Sign out / sign in with the new password.
3. Show **Forgot password — restore defaults** (warn: wipes custom local users).

---

## 10. Script notes for recording a tutorial video

**Setup before record**

- Clean browser profile or clear only if you want default seeds (ask admin for credentials).
- Relay running on the host; one sample Zebra IP or PDF-only path if no printer.
- One BarTender `.zip` pack ready for Lesson 5.
- Screen at 100% zoom; app on **Light** or **Brand** theme for readability; cursor highlighter optional.

**Camera / framing**

- Full app window; crop browser chrome if noisy.
- Zoom the canvas briefly when showing marquee / red selection / Size (mm).
- Cutaway (or picture-in-picture) to the terminal when starting `npm run relay` / `npm run tauri:dev`.

**What to say (short lines)**

- “Local-first — you can design without a server; the master is for shared serials and the library.”
- “Red outline means selected — marquee or Shift-click to grab a group.”
- “Double-click to edit; Size in millimeters follows the handles.”
- “Shared means open; Controlled means exclusive edit and numbers that never repeat.”
- “If the master is down, Controlled sequential print stops on purpose — duplicates are worse than a wait.”
- “OS driver print needs the desktop app; Network or PDF works in the browser.”
- “Don’t run two relays on the same state file.”

**What to show as callouts (on-screen text)**

- Build / Data & Print / Govern tabs  
- Master server URL + Test connection  
- Serialization: static vs auto-increment  
- Shared vs Controlled badges  
- `server/data/ramko-state.json` path (Finder/terminal)  
- Chrome warning on trycloudflare (if demoing a tunnel)

**Pacing**

- One lesson = one chapter marker in the video.  
- Pause after each Print so viewers see the readiness chip.  
- End with “STATUS.md for live tunnel URLs and handoff; this guide for how-to. Ask your admin for sign-in credentials.”

---

## 11. Quick reference — roles

| Role | Design | Print | Govern | Parts DB | Research audit | Manage users |
|---|---|---|---|---|---|---|
| admin | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| designer | ✓ | ✓ | ✓ | ✓ | — | — |
| operator | — | ✓ | — | — | — | — |
| viewer | — | — | view | — | — | — |

---

## 12. Where to go next

| Need | Doc |
|---|---|
| What’s done / missing / live tunnel URLs | **[STATUS.md](./STATUS.md)** |
| Upload working code to GitHub | **§2 → Upload when working** (this file) |
| Thermal printers, ZT510, OS driver, relay print | **[THERMAL-PRINT.md](./THERMAL-PRINT.md)** |
| BarTender `.btw` / zip import details | **[BARTENDER-IMPORT.md](./BARTENDER-IMPORT.md)** |
| Relay endpoints & serial safety | **[server/README.md](./server/README.md)** |
| Honest BarTender gap list | **[BARTENDER-GAP.md](./BARTENDER-GAP.md)** |
