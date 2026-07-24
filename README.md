# Ramko Track

**A modern, fair-licensed, traceability-first alternative to BarTender** — label & barcode design for **Windows desktop + Web**.

| Doc | Purpose |
|---|---|
| **[STATUS.md](./STATUS.md)** | Full handoff — what’s done, backlog, gotchas |
| **[CHANGELOG.md](./CHANGELOG.md)** | What shipped by date |
| **[PLAN.md](./PLAN.md)** | Research & long-term roadmap |
| **[RAMKO-UI-DEFAULTS.md](./RAMKO-UI-DEFAULTS.md)** | Dark / Light / Brand UI standard |
| **[BARTENDER-IMPORT.md](./BARTENDER-IMPORT.md)** | Migrate BarTender `.btw`, BTXML, ZPL |
| **[BARTENDER-GAP.md](./BARTENDER-GAP.md)** | What’s missing vs BarTender (honest gap list) |
| **[THERMAL-PRINT.md](./THERMAL-PRINT.md)** | ZPL/TSPL/TCP/USB/PDF printing |
| **[server/README.md](./server/README.md)** | Optional LAN relay — browser printing + shared serial counters |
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

**Public live link** (Cloudflare tunnel → Vite HMR — updates on every save):

```bash
npm run web:tunnel
```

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

## Build

```bash
npm run build
```

---

## What works now

### Designer (Build tab)
- WYSIWYG **mm-precise** canvas (Konva): text, box, line, image, barcodes, **date/time**
- **Templates** — product 4×2, shipping 4×6, GS1 DataMatrix, Avery 5160, blank
- **Layers** panel — select, z-order, double-click to edit
- **Toolbar** — + barcode/text/box/image, undo/redo, zoom, snap/grid, duplicate/paste/delete
- **Right-click** context menu — add at cursor, paste, duplicate
- **Click to edit** text/barcodes — inspector + **inline editor on canvas**; live bwip preview
- **Drag** to move; **corner handles** to resize (full-label border no longer blocks barcodes)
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
- **TCP :9100**, watch folder (**processed/** or **keep-in-place**), REST print API (Tauri)
- Save/load **`.ramko.json`**
- **Import BarTender** — `.btw` (best-effort), **BTXML `.xml`**, **`.zpl`**, Ramko JSON (see **[BARTENDER-IMPORT.md](./BARTENDER-IMPORT.md)**)

---

## Quick test

1. Open the app → **Build** tab → pick **Product 4×2**
2. Click the linear barcode → type in the inline editor or inspector
3. Drag the barcode; resize with corner handles (inspector should show **Barcode**, not Box)
4. **Data & Print** → load sample CSV → preview rows → **Download ZPL batch** or **Export PDF batch**
5. Desktop: printer IP → **Send ZPL over TCP**

---

## Next

Real **Zebra** + **Godex/TSC** validation · **Windows** desktop build · SQL/ODBC · UDI/GHS packs

---

## License

See repository; product licensing story is documented in **PLAN.md** (fair, non–printer-locked).
