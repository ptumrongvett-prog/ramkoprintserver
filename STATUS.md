# Ramko Track — Status & Handoff

| | |
|---|---|
| App | **Ramko Track** |
| Goal | Better alternative to **BarTender (Seagull Scientific)** — label design, barcodes, batch print, automation, traceability |
| Local path | `~/Documents/GitHub/Ramko-Track` |
| UI standard | `RAMKO-UI-DEFAULTS.md` (kit copied into `src/styles/` + logo) |
| Full research plan | `PLAN.md` |
| Date of this note | **2026-07-23** |
| Leaving off | BarTender-parity UI landed; app committed + on GitHub; Windows Tauri / real Zebra print still unverified on hardware |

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
| Printer language (v1) | **ZPL** (Zebra-class); DPI default **203** |
| UI | Must follow **RAMKO-UI-DEFAULTS** — Dark / Light / Brand, tokens only, official logo |
| Licensing story | No printer-based lock; templates = open JSON |

---

## 3. Where the code lives

```
~/Documents/GitHub/Ramko-Track/
├── PLAN.md                 # Deep research + original roadmap
├── STATUS.md               # THIS FILE — progress + handoff
├── README.md               # How to run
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
│   ├── types/label.ts      # Label document model
│   ├── components/
│   │   ├── LabelCanvas.tsx
│   │   ├── BarcodeImage.tsx
│   │   ├── BarcodePicker.tsx   # Categorized symbology modal + live preview
│   │   ├── Inspector.tsx
│   │   └── BatchPrintPanel.tsx
│   └── lib/                # csv, excel, zpl, barcodeCatalog, print, printLog…
└── src-tauri/              # Desktop: TCP print, watch folder, REST print API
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

If the browser shows a **white screen**: clear Vite cache and restart  
`rm -rf node_modules/.vite && npm run dev`  
(This happened once after deleting a conflicting `theme.js`.)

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
- [x] **Zebra stock size presets** + custom mm/in + swap W↔H
- [x] Elements: **text, rect, line, barcode, image**
- [x] Barcodes via **bwip-js** + categorized **Select Bar Code** picker (Common / GS1 / Health Care / Postal) with live preview
- [x] Expanded symbologies (Code39/93, ITF-14, EAN-8, UPC-E, DataBar, Aztec, MaxiCode, HIBC, postal, …) mapped in TS + Rust ZPL
- [x] `{{field}}` variable resolution + sample data editor + **Data fields** click-to-insert panel
- [x] **Serialization** (`{{serial}}` auto-increment, start/pad)
- [x] Export **PNG** + exact-size **PDF** (single)
- [x] **CSV** + **Excel** batch load + row preview
- [x] **PDF batch** (one page per row)
- [x] **ZPL emitter** + download single/batch `.zpl`
- [x] **Image → ZPL ^GFA** graphic field (1-bit hex)
- [x] Zebra **Browser Print** hook (web, if agent installed)
- [x] **TCP :9100** raw ZPL send (Tauri command `send_raw_tcp`)
- [x] **Watch folder** (Tauri) — debounce 500ms, drop CSV/JSON/ZPL → TCP print → move to `processed/`
- [x] **Local REST print API** — raw ZPL **or** `{ rows, template }` (queued to UI for merge/ZPL)
- [x] **Print-time operator form** — lot / qty plus **custom prompt fields**
- [x] **Print log + reprint** (localStorage)
- [x] Save/load `.ramko.json` templates
- [x] **Undo / redo** (⌘Z / ⌘⇧Z) + history stack
- [x] **Align** to label edges (L/C/R/T/M/B) via `align.ts`
- [x] **Rotate 90°** toolbar action
- [x] **Z-order** (Back / Fwd / Bottom / Top)
- [x] **Snap 1 mm** + **grid** + **mm rulers** toggles
- [x] **Zoom** 50–400% (Stage scale)
- [x] Text **bold / italic / underline** + font-family picker
- [x] Sample CSV at `/sample-batch.csv`

### 5.3 Ramko UI integration
- [x] Copied kit `tokens.css` / `components.css` / logo / `RAMKO-UI-DEFAULTS.md`
- [x] Dark / Light / Brand theme switcher (`localStorage` key `ramko-theme`)
- [x] Component classes (`.btn`, `.input`, `.segmented`, etc.)
- [x] No decorative green gradients; token-driven layout CSS
- [x] Fixed white-screen caused by stale `theme.js` resolution

---

## 6. What works when you click around

1. Open `http://localhost:1420`
2. See RAMKO logo + Dark/Light/Brand
3. Drag elements on the sample label (snap/grid/rulers optional; zoom ±)
4. Toolbar: Undo/Redo, align, Rotate 90°, z-order, Snap/Grid/Rulers, zoom
5. **+ Barcode** or Inspector → **Select Bar Code…** → categorized picker with live preview
6. Left: Data fields (click → insert `{{field}}`), Operator prompts, CSV/Excel → Export PDF / ZPL
7. Right: label size, DPI, sample fields, text B/I/U + font, selected element
8. Desktop only: TCP print, watch folder (`processed/`), REST API

---

## 7. What’s NOT done (leave-off backlog)

### P0 — Remaining production gates
1. **Test on a real Zebra** (confirm ZPL coords/DPI; fix emitter quirks)
2. **Windows** `tauri:build` smoke test (primary desktop target)

### P1 — Finish Phase 2 Automation
3. **TSPL** emitter for Godex/TSC (if needed)
4. SQL/ODBC connectors
5. Watch: optional keep-in-place mode (currently always moves to `processed/`)

### P2 — Designer polish
6. Multi-select align relative to selection
7. More stock presets (Avery sheets)
8. Even more of bwip-js’s 100+ symbologies (core BarTender-visible set is in)

### P3 — Enterprise / “Track” signature
9. Template versioning + approvals
10. SSO / RBAC / audit
11. GS1 AI builder / UDI / GHS packs
12. RFID

---

## 8. Known issues / gotchas

| Issue | Notes |
|---|---|
| White screen after theme work | Vite cached deleted `theme.js` → restart + `rm -rf node_modules/.vite` |
| Node engine warnings | Project on Node 20.18; Vite 8 was abandoned for **Vite 5.4** |
| TCP / watch / API disabled in browser | Need `npm run tauri:dev` |
| REST rows+template | Headless merge in Rust; UI not required for that path |
| No real printer verified yet | ZPL generated but not validated on hardware |
| Some symbologies → ZPL fallback | Unsupported ZPL natives emit as ^BC Code128 of resolved text |
| Italic/underline in ZPL | Not native — preview/PNG/PDF only; ZPL uses ^A0 |
| Tauri permissions | Defined in `src-tauri/permissions/ramko.toml` |

---

## 9. Phase map (vs PLAN.md)

| Phase | Intent | Status |
|---|---|---|
| **0** Scaffold + model + PNG/PDF | Done | ✅ |
| **1** MVP designer + CSV merge | Done (undo/align/snap/z-order/rulers/zoom/text format) | ✅ |
| **2** ZPL + automation | Mostly done | 🟡 (ZPL/TCP/watch/API/log/forms/images in; SQL/TSPL out) |
| **3** Enterprise mgmt | Not started | ⬜ |
| **4** GS1/UDI/GHS / RFID | Not started | ⬜ |
| **UI kit** Ramko defaults | Done | ✅ |
| **BarTender UI parity** (picker/rulers/zoom/data fields) | Done | ✅ |

---

## 10. Key technical notes for the next agent

- **Label model:** `src/types/label.ts` — keep JSON stable; bump `version` if breaking.
- **Barcode catalog:** `src/lib/barcodeCatalog.ts` + `BarcodePicker.tsx`.
- **History:** `src/lib/history.ts` — every doc mutation goes through `commit` in `App.tsx`.
- **One render path:** canvas preview + PNG/PDF share `exportLabel.ts`; ZPL is async in `zpl.ts` (+ `zplImage.ts` for ^GFA).
- **Preview data:** App holds `previewData`; BatchPrintPanel drives CSV row index + operator fields.
- **Tauri commands:** `send_raw_tcp`, `set_print_template`, `start/stop_watch_folder`, `start/stop_print_api`, `get_print_api_status`.
- **Theme:** `src/lib/theme.ts` — never reintroduce a `theme.js` that shadows it.
- **UI rule:** no hardcoded hex in component CSS; use `var(--color-*)` / kit classes.

---

## 11. Suggested first commands next session

```bash
cd ~/Documents/GitHub/Ramko-Track
npm run dev
# then: print a real ZPL to a Zebra IP, Windows build smoke
```

**Handoff one-liner:**  
*Ramko Track is a running BarTender-alternative with Ramko UI, symbology picker, rulers/zoom, data fields, custom operator prompts, undo/align/snap, CSV/Excel batch, ZPL (incl. images), print log, and Tauri TCP/watch/API — next: real printer test, Windows build, TSPL/SQL if needed.*
