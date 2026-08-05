# Ramko Track

**A modern, fair-licensed, traceability-first alternative to BarTender** — label & barcode design for **Windows desktop + Web**.

**New to the app?** Start with **[USER-GUIDE.md](./USER-GUIDE.md)** — what Ramko Track is, operator/admin how-to, and a step-by-step tutorial for training or recording a video.

| Doc | Purpose |
|---|---|
| **[USER-GUIDE.md](./USER-GUIDE.md)** | Operator & admin how-to + training / video tutorial |
| **[STATUS.md](./STATUS.md)** | Full handoff — what’s done, backlog, gotchas |
| **[CHANGELOG.md](./CHANGELOG.md)** | What shipped by date |
| **[PLAN.md](./PLAN.md)** | Research & long-term roadmap |
| **[RAMKO-UI-DEFAULTS.md](./RAMKO-UI-DEFAULTS.md)** | Light / Brand UI standard |
| **[BARTENDER-IMPORT.md](./BARTENDER-IMPORT.md)** | Migrate BarTender `.btw`, BTXML, ZPL |
| **[BARTENDER-GAP.md](./BARTENDER-GAP.md)** | What’s missing vs BarTender (honest gap list) |
| **[THERMAL-PRINT.md](./THERMAL-PRINT.md)** | ZPL/TSPL/TCP/USB/PDF + browser print bridge |
| **[server/README.md](./server/README.md)** | Optional LAN relay — browser printing + shared serial counters |
| **[SERIALIZATION-ENGINE.md](./SERIALIZATION-ENGINE.md)** | Configurable multi-format label codes (MSSQL profiles + `{{generatedCode}}`) |
| **Govern tab** (in app) | Roles, library versions, audit, ERP HTTP, automation rules, print queue |

**Repo:** [github.com/JohnCavazos1/Ramko-Track](https://github.com/JohnCavazos1/Ramko-Track)

---

## Run (web)

Day-to-day design and templates work in the browser — no Tauri required.

```bash
cd ~/Documents/GitHub/Ramko-Track
npm install
npm run dev
```

Open **http://localhost:1420** (if the UI looks stale, stop whatever is on port 1420 and run `npm run dev` again).

**Permanent public UI** (Firebase Hosting — stays up without the Mac):

| | |
|---|---|
| **Share this** | **https://a1-ramko-ai-agent.web.app** |
| Redeploy after UI changes | `npm run deploy` (build + Firebase Hosting) |

Master/relay (serials, prints → Sheet, Parts DB) still runs on the Mac via `npm run relay` — permanent UI ≠ permanent relay. Temporary Cloudflare tunnel (`npm run web:tunnel`) is only for live Vite HMR demos.

Templates and saved labels persist in the browser (`localStorage`). Import a BarTender
`.zip` pack → **Save all as Ramko templates** (or Govern → Saved labels →
**Import BarTender zip → Ramko templates**) so labels show under **Build → Templates**.
## Run (desktop — TCP, watch folder, REST API)

```bash
npm run tauri:dev
```

Desktop **How to print** defaults to **Installed OS / Zebra driver** (auto-refresh + soft-select ZT510 when present). Browser sessions default to **Network** via the central relay when available.

## Run (shared relay — browser printing + one serial counter for everyone)

```bash
npm run relay
```

Optional for multi-user web setups. In a second terminal keep `npm run dev` running,
then point the app at the printed URL under **Data & Print → Central server**.
Browsers on the LAN can print to :9100, share serial counters, and sync the
template library (`/templates`) without the desktop app. With no relay the app
stays fully local-first. See **[server/README.md](./server/README.md)**.

## Build & deploy (permanent site)

```bash
npm run build          # → dist/
npm run deploy         # build + Firebase Hosting → https://a1-ramko-ai-agent.web.app
```

## Upload when working (GitHub)

John’s path: develop locally until it works → **commit + push** (GitHub Desktop or git) → **`npm run deploy`** to refresh the permanent URL. Push alone backs up code; it does not update Firebase Hosting. Full steps: **[USER-GUIDE.md → Upload when working](./USER-GUIDE.md)**.
---

## What works now

### Designer (Build tab)
- WYSIWYG **mm-precise** canvas (Konva): text, box, line, image, barcodes, **date/time**
- **Templates** — product 4×2, shipping 4×6, GS1 DataMatrix, Avery 5160, blank
- **Layers** panel — select, z-order, double-click to edit
- **Toolbar** — + barcode/text/box/image, undo/redo, zoom, snap/grid, duplicate/paste/delete
- **Right-click** context menu — add at cursor, paste, duplicate, delete
- **Single-click** selects; **drag** to move (text has a full-box hit target so sparse text is grabable)
- **Double-click** text/barcode — opens the on-canvas value editor (Escape or empty canvas closes it)
- **Delete** — toolbar, Inspector, context menu, **Delete** key (works while the canvas editor is focused); sample-data fields have a per-row **×**
- Undo/redo, align, rotate 90°, rulers, zoom 50–400%
- **Select Bar Code** modal — categorized symbologies + live preview
- Text bold/italic/underline + font family
- **Zebra + Avery/sheet** stock presets

### Data & print (Data & Print tab)
- **Data fields** — click to insert `{{field}}`
- Operator form — lot/qty + custom print-time prompts
- `{{serial}}` auto-increment
- **CSV / Excel** batch — row preview
- Export **PNG** / **PDF** (single + batch)
- **ZPL** download (TS + Rust; images as ^GFA)
- **TSPL** batch download (Godex/TSC v1)
- **Barcode pre-flight** · **GS1 AI builder**
- **Zebra Browser Print** (web, if agent installed)
- **Network print from the browser** — `npm run dev` mounts a local Node bridge at `/__ramko/print` so **Print labels** can reach `:9100` without Tauri (see **[THERMAL-PRINT.md](./THERMAL-PRINT.md)**)
- **TCP :9100**, watch folder (**processed/** or **keep-in-place**), REST print API (Tauri)
- Save/load **`.ramko.json`**
- **Import BarTender** — `.btw` (zlib inflate + fields), **BTXML `.xml`**, **`.zpl`**, Ramko JSON (see **[BARTENDER-IMPORT.md](./BARTENDER-IMPORT.md)**)

---

## Quick test

1. Open the app → **Build** tab → pick **Product 4×2**
2. **Drag** text and barcodes freely; **double-click** to edit values
3. Resize with corner handles (inspector should show **Barcode**, not Box)
4. **Data & Print** → set printer IP `10.6.0.22` → **Print labels** (browser bridge) or load CSV → **Download ZPL batch**
5. Desktop: printer IP → **Send ZPL over TCP** / OS driver

---

## Next

Real **Zebra** + **Godex/TSC** validation · **Windows** desktop build · SQL/ODBC · UDI/GHS packs

---

## License

See repository; product licensing story is documented in **PLAN.md** (fair, non–printer-locked).
