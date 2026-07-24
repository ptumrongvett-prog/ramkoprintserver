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
| **[THERMAL-PRINT.md](./THERMAL-PRINT.md)** | ZPL/TSPL/TCP/USB/PDF + browser print bridge |
| **Govern tab** (in app) | Roles, library versions, audit, ERP HTTP, automation rules, print queue |

**Repo:** [github.com/JohnCavazos1/Ramko-Track](https://github.com/JohnCavazos1/Ramko-Track)

---

## Run (web)

```bash
cd ~/Documents/GitHub/Ramko-Track
npm install
npm run dev
```

Open **http://localhost:1420** (if the UI looks stale, stop whatever is on port 1420 and run `npm run dev` again).

## Run (desktop — TCP, watch folder, REST API)

```bash
npm run tauri:dev
```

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
