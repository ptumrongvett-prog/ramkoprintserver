# Ramko Track — Status & Handoff

| | |
|---|---|
| App | **Ramko Track** |
| Goal | Better alternative to **BarTender (Seagull Scientific)** — label design, barcodes, batch print, automation, traceability |
| Local path | `~/Documents/GitHub/Ramko-Track` |
| GitHub | `https://github.com/JohnCavazos1/Ramko-Track` |
| UI standard | `RAMKO-UI-DEFAULTS.md` (kit copied into `src/styles/` + logo) |
| Full research plan | `PLAN.md` |
| Change log | `CHANGELOG.md` |
| Date of this note | **2026-07-23** |
| Leaving off | Real Zebra + Godex/TSC hardware validation, Windows `tauri:build` smoke, SQL/ODBC connectors |
| Accountability | Local audit + optional **HTTP audit sync**. PIN login available (lock off by default). SSO = authorize URL kickoff only. DB = HTTP/local CSV (not native ODBC). |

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
| UI | Must follow **RAMKO-UI-DEFAULTS** — Dark / Light / Brand, tokens only, official logo |
| Licensing story | No printer-based lock; templates = open JSON |

---

## 3. Where the code lives

```
~/Documents/GitHub/Ramko-Track/
├── PLAN.md                 # Deep research + original roadmap
├── STATUS.md               # THIS FILE — progress + handoff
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
│       └── theme.ts, units.ts, resolve.ts, serial.ts, automation.ts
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

Production build check:

```bash
npm run build
```

### Dev gotchas

| Symptom | Fix |
|---|---|
| White screen after theme work | `rm -rf node_modules/.vite && npm run dev` |
| UI changes not visible | Port **1420** may be an old process — kill it and restart dev server |
| TCP / watch / API missing | Use **`npm run tauri:dev`**, not browser-only |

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
- [x] **Serialization** (`{{serial}}` auto-increment)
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
- [x] **Template gallery** (product, shipping, GS1, Avery, blank)
- [x] **Layers panel** — select, z-order, edit from list
- [x] **Canvas toolbar** — add barcode/text/box/image, duplicate/paste/delete
- [x] **Context menu** — create at cursor, clipboard actions
- [x] **Live assets** — click text/barcode/QR to edit; **inline editor** on canvas; drag move; resize via Konva **Transformer**
- [x] **Full-bleed border fix** — outline no longer blocks hit-testing on barcodes (see §8)

### 5.4 Ramko UI integration
- [x] Kit tokens/components + logo
- [x] Dark / Light / Brand (`localStorage` `ramko-theme`)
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
| Login disabled | `ACCESS_LOGIN_ENABLED = false` — audit user shows local session (admin), not named operators |
| Accountability scope | Print/reprint now write Govern audit; data is **localStorage only** (clears with browser profile) |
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
