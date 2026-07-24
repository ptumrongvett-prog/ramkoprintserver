# Ramko Track

**A modern, fair-licensed, traceability-first alternative to BarTender** — label & barcode design for **Windows desktop + Web**.

**Where we left off / what’s built:** **[STATUS.md](./STATUS.md)** ← start here next session  

Full research & roadmap: **[PLAN.md](./PLAN.md)**  
UI standard: **[RAMKO-UI-DEFAULTS.md](./RAMKO-UI-DEFAULTS.md)** (Dark / Light / Brand themes)

## Run (web)

```bash
cd ~/Documents/GitHub/Ramko-Track
npm install
npm run dev
```

Open **http://localhost:1420**

## Run (desktop / TCP print)

```bash
npm run tauri:dev
```

## What works now

- WYSIWYG mm-precise designer (text, box, line, image, barcodes)
- **Undo/redo**, align, **Rotate 90°**, z-order, snap + grid + **mm rulers**, **zoom 50–400%**
- **Select Bar Code** modal — categorized symbologies with live bwip-js preview
- Text **bold / italic / underline** + font-family
- **Data fields** panel — click to insert `{{field}}` into text/barcode
- Operator form — lot / qty plus **custom print-time prompts**
- `{{field}}` variables + sample data + auto serial `{{serial}}`
- **CSV / Excel batch** — preview rows
- Export **PNG** / exact-size **PDF** (single + batch)
- **ZPL** download (incl. image ^GFA) single or batch — TS + Rust emitters
- **Zebra Browser Print** hook (web, if agent installed)
- **TCP :9100**, watch folder → `processed/`, REST print API (Tauri)
- Print log / reprint · Save / load `.ramko.json` templates

## Quick test

1. Open the app
2. **+ Barcode** → pick a symbology from the dialog (live preview)
3. Left panel → click a data field chip → inserts into selected text/barcode
4. Load sample CSV → set operator Lot / Qty → Prev/Next to preview
5. **Download ZPL batch** or **Export PDF batch**
6. For a real Zebra: desktop app → enter printer IP → **Send ZPL over TCP**

## Next

Real printer validation · Windows build · TSPL · SQL connectors
