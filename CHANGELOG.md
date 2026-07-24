# Changelog

All notable changes to **Ramko Track** are summarized here. For full handoff context see **[STATUS.md](./STATUS.md)**.

## 2026-07-24 — Print bridge, .btw inflate, canvas drag/delete

### Added
- **Browser network print** — Vite middleware `POST /__ramko/print` + `npm run print-bridge`; main Print button works without Tauri.
- **`scripts/test-print.ps1`** — no-install ZPL test to a network Zebra; verifies via label counter.
- **`.btw` zlib inflate** — recovers ~20 real objects/label from BarTender 2022 stock templates (see **BARTENDER-IMPORT.md**).
- Sample-data fields: per-row **×** remove.
- Inline editor **Delete** button; Escape closes the overlay.

### Fixed
- Windows OS-driver raw send used `\\localhost\share` (fails on unshared printers) → Win32 spooler RAW path (needs MSVC build to verify).
- Network print readiness blocked the browser even after the bridge existed.
- `.btw` import turned every string into a barcode (global symbology hint + substring `ean`).
- Selecting text/barcode opened a floating editor that **blocked dragging** other objects; editor is now **double-click only**.
- Text hit targets were glyph-only — full-box invisible hit rect so all text is draggable.
- Delete key ignored while the canvas editor was focused.

### Changed
- Default network printer IP placeholder → `10.6.0.22`.
- Docs: README, THERMAL-PRINT, BARTENDER-IMPORT, BARTENDER-GAP updated for bridge + inflate + drag UX.

## 2026-07-23 — Designer UI, automation extras, canvas fixes

### Added
- **Build / Data & Print** workspace tabs — canvas-first layout with templates + layers on Build; batch/automation on Data & Print.
- **Template gallery** — Product 4×2, Shipping 4×6, GS1 DataMatrix, Avery 5160, blank presets (`src/lib/templates.ts`).
- **Layers panel** — select, reorder (z-order), visibility-style list; double-click to edit value.
- **Canvas toolbar** — + Barcode / Text / Box / Image, undo/redo, zoom, snap/grid toggles, duplicate/paste/delete.
- **Context menu** on canvas — add elements at cursor, paste, duplicate, delete.
- **Inline on-canvas editor** for text and barcodes — type/paste at selection; live preview; hides while dragging.
- **Click-to-edit flow** — mousedown selects; click focuses inspector + inline editor (`editFocusKey` in `App.tsx`).
- **GS1 AI builder / validator** (`src/lib/gs1.ts`, `Gs1Helper.tsx`).
- **Barcode pre-flight** — quiet zone, DPI, min size warnings (`src/lib/preflight.ts`).
- **Date/time element** type + ZPL/export paths (`src/lib/datetime.ts`).
- **Avery / sheet stock** presets in `zebraStocks.ts` (5160, 5163, 5164, L7163, etc.).
- **TSPL batch download** — Godex/TSC v1 emitter (`src/lib/tspl.ts`).
- **Watch folder keep-in-place** option (localStorage `ramko-watch-keep`).
- **createElementAt** / **duplicateElement** helpers for context-menu placement.
- **DesignRibbon.tsx** (optional ribbon; not wired in main layout — kept for future).

### Fixed
- **Drag resize (Transformer) broken** — full-bleed label border rect was drawn on top and stole hits; inspector showed “Editing Box” while user tried to scale barcodes. Border now renders behind content and is non-interactive until selected from Layers.
- **Default template** — border rect is first in element list (back of stack).
- **QR / DataMatrix** — transform handles keep aspect ratio.
- **Stale dev server** — if port 1420 serves old bundle, kill process and restart `npm run dev` for HMR/click-edit fixes.

### Changed
- Inspector: **Edit selected** section first; position/size in collapsible details.
- `BarcodeImage`: select on mousedown, edit focus on click, transform commits w/h in mm.

## 2026-07-23 (earlier) — Symbology & ZPL

- Valid bwip-js bcids, DataBar family, corrected ZPL command mapping (Rust + TS).

## 2026-07-23 — Initial designer ship

- Ramko Track designer with BarTender-parity UI baseline (picker, rulers, zoom, data fields, undo, ZPL/TCP/watch/API).

## 2026-07-23 — Project start

- Research plan (`PLAN.md`), repo scaffold, Tauri v2 shell.
