# Changelog

All notable changes to **Ramko Track** are summarized here. For full handoff context see **[STATUS.md](./STATUS.md)**.

**2026-07-25 session (worked + false starts):** skim **[STATUS.md → 2026-07-25 Session log](./STATUS.md#2026-07-25--session-log-worked--didnt)** — Konva last-char clip, FontPicker (29), admin versioned rotation, OCR per-word + kind-bulk, canvas multi-select Edit Selected; plus honest “didn’t work” notes.

## 2026-07-25 — Edit selected writes to every selected object

### Fixed
- **Multi-select in the label editor was single-select in disguise.** Selecting two text objects showed "2 selected" on the canvas, but the **Edit selected** panel was rendered from — and wrote only to — the last one clicked, so ticking Bold, picking a Font, changing Size or retyping the Text moved one object and left the rest alone. Every control in the panel now broadcasts to the whole selection.
- Properties travel only where they belong: font family / size / bold / italic / underline / colour / align / auto-fit reach text **and** date-time objects, stroke and stroke width reach boxes, lines and tables, position / size / rotation reach everything. A `value` (or date `format`) stays inside its own kind, so editing text with a barcode also selected can never overwrite the barcode data.
- The whole fan-out is one `setDoc`, so a multi-object change is a **single undo step** — one ⌘Z puts every object back.

### Added
- Multi-select affordances in the panel: header reads **"Editing 2 selected · 2 Text objects"**, a hint says changes apply to all, controls whose values disagree render blank with a **"Mixed"** placeholder (typing writes the new value to all), and Bold / Italic / Auto-fit / human-readable render **indeterminate** — clicking a mixed box turns the property on everywhere.
- `src/lib/multiEdit.ts` — pure `buildSelectionPatches` / `sharedValue` / `selectionForProp` / `describeSelection`, covered by 15 smoke assertions, plus `scripts/verify-multiselect-inspector.mts` (Playwright) proving Bold, Font, Size and Text all land on both objects and that single-selection editing is unchanged.

## 2026-07-25 — Font picker that previews every typeface

### Changed
- **Font control (Edit selected → Font)** is no longer a native `<select>`. A browser paints every `<option>` in the system UI font, so the grouped catalog added earlier the same day still read as one long list of look-alike names — you had to apply a font and look at the canvas to see what it was. The new `FontPicker` (`src/components/FontPicker.tsx`) renders **each row in its own typeface**, the way Google Docs and Figma do, with a type-to-filter search box, Sans / Serif / Mono / Display headers that stick while you scroll, a check on the current font, and the closed control showing the active font in its own face.
- Keyboard and pointer complete: ↑/↓ · Home/End to move, Enter to apply, Esc to close and return focus to the trigger, Tab trapped inside while open, click-outside dismisses, `combobox`/`listbox`/`option` roles with `aria-activedescendant`. The popup is anchored `position: fixed`, so it can be wider than the narrow inspector column, flips above the trigger when there is no room below, and clamps to stay on-screen.

### Added
- **Font control for Date / time objects.** `DateTimeElement` has carried a `fontFamily` since it was introduced and both the canvas and PNG/PDF export honour it, but the inspector never exposed a way to change it — date stamps were stuck on whatever the template shipped. The Font picker and a **Size (mm)** field are now wired up there too.
- **Ten more system faces**, taking the catalog from 19 to 29: Avenir Next, Futura, Optima, Calibri, Franklin Gothic (sans) · Cambria, Baskerville (serif) · Consolas (mono) · Rockwell Slab, Copperplate (display). All web-safe / OS-installed — nothing downloads a webfont, so offline design and print stay byte-identical.

### Notes
- `FONT_FAMILY_GROUPS` is now the single source of truth in `src/lib/barcodeCatalog.ts`; `FONT_FAMILIES` and the label map derive from it, so a family can no longer appear in the flat list and be missing from a group. Smoke test asserts no duplicate stacks, no duplicate display names, and that every family survives the quoting `textMetrics` applies before Konva measures it.
- Windows-only faces (Calibri, Cambria, Consolas, Franklin Gothic, Segoe UI) fall back to their nearest installed sibling on macOS, so a Mac shows 22 visually distinct faces out of the 29 rows; a Windows station resolves more of them.

## 2026-07-25 — Reload shop pack on demand

### Added
- **"Reload shop pack" button** (Template library header) — force re-imports the bundled `Bartender1.zip` even when the seed flag says the pack is already loaded. Use it after deleting size folders or templates by hand; `reloadDefaultLabelPack` in `src/lib/seedDefaultPack.ts` bypasses both the localStorage seed flag and the browser HTTP cache. Re-importing updates matching templates in place, so pressing it twice does not duplicate anything.

### Notes
- Verified `public/packs/Bartender1.zip` is intact and tracked in git (41 entries, all 7 size folders: 1x0.5, 1x1, 2x1, 3x1, 4x2, 4x3, 4x6). No pack files were missing.

## 2026-07-25 — Protected Sheet backup + image copy/cut/convert

### Added
- **Protected Google Sheet backup** (Govern → Activity, admin only) — separate from MasterDataBaseGH PrintTrace. Uses the same Connect Google token; first run creates `Ramko Track — Protected Backup` (tabs README_PROTECT, Snapshots, Library, Serials, UsersRoster). Passwords are never written. Optional throttled auto-backup after library check-in.
- **Cut** for canvas objects (⌘X / context menu / toolbar) — copy then delete; images keep their `src` on the app clipboard.
- **Convert image (OCR)…** — context menu + toolbar when a selected or clipboard image has a `src`; opens `ScanDialog` with that image so you pick text/barcodes via the checklist (same as Smart OCR).

### Fixed
- Paste-here was never disabled (truthy empty array); now gates on clipboard length.
- Image Copy / Paste already preserved `src`; Cut + Convert after copy/cut make the template-image → asset workflow explicit.

## 2026-07-25 — Controlled serials moved to the cloud (no Mac)

### Changed
- **Controlled template serials** now allocate from **Firestore** in project `a1-ramko-ai-agent` (`src/lib/cloudSerials.ts`). Stations do **not** need John's Mac or `npm run relay` for never-repeat numbers.
- Allocate is a Firestore **transaction** (read → reserve → write) so two browsers cannot get the same block. An append-only `serialAllocations` ledger keeps every grant.
- If the cloud is unreachable, Controlled print is **blocked** (still never falls back to localStorage).
- Optional Mac relay URL is only for LAN printer forwarding — copy in Data & Print updated.

### Added
- `firestore.rules` / `firestore.indexes.json` · Firebase web app config in `src/lib/firebaseApp.ts`.

## 2026-07-25 — Scan / OCR barcode capture

### Added
- **Scan a barcode from a photo or the camera** — new `ScanDialog` + `src/lib/scan.ts`. Two-stage pipeline: it first tries to actually decode the symbol with ZXing (`@zxing/library`: Code128, QR, EAN/UPC, DataMatrix, PDF417, ITF…), and **if the code can't be decoded it OCRs the human-readable digits** printed under it (`tesseract.js`) and fills the value anyway. The result shows a badge ("Decoded barcode" vs "Read digits (OCR)"), confidence, and the value stays editable with alternative OCR readings offered as chips.
- **Scan buttons** wired into the **Inspector → Barcode data** input (also sets the detected symbology) and every text/number field in the **Data & Print → Print form**.
- Both libraries are **lazy-loaded** on first scan, so the initial bundle is unchanged; ZXing splits into its own ~415 KB chunk. Note: `tesseract.js` fetches its worker/wasm/English model from a CDN on first OCR, so the OCR fallback needs internet the first time (decode-only works offline).

## 2026-07-25 — Default shop pack + zip size folders + launch layout

### Added
- **Default shop pack loads automatically** — `Bartender1.zip` is bundled with the app (`public/packs/`) and seeds the local library on first launch (`src/lib/seedDefaultPack.ts`). No manual import needed; the status bar reports "Loaded default label pack (29 templates)". Re-seeds if the expected size folders go missing; seed version `bartender1-v2`.
- **Zip size folders become library folders** — importing a pack now mirrors its internal folder structure (`1x0.5`, `1x1`, `2x1`, `3x1`, `4x2`, `4x3`, `4x6`) instead of dumping everything into one folder named after the zip (`sizeFolderFromZipPath` in `src/lib/import/zip.ts`). "Import here…" on a specific folder still targets that one folder.

### Changed
- **Launch layout:** loaded pack size groups start **collapsed** (open one via its dropdown); **default stock templates start expanded**, with a **Show / Hide** toggle whose choice is remembered per browser (`ramko-track-show-builtin-stock-v1`).
- The empty **Imported packs** placeholder folder is hidden from the folder list when it has no templates.
- Stock section heading reads **Shop templates** when a pack drives the list.

## 2026-07-25 — Stock templates follow the imported pack

### Changed
- **Design → Stock templates** now lists the labels of the packs you imported instead of only the built-in layouts. Entries are grouped by the size read from each file's contents (`<TemplateSize>` / doc size), so a Bartender pack shows `1.8×1″ Fastport2x1`, `3×1″ Old Tracking Label` and so on, each with the `renderThumb` preview and the folder it came from. Picking one opens that template exactly like the library list does.
- Size chips above the list come from the pack sizes when a pack is present; selecting one shows every template at that size (no per-size cap) and narrows the built-in group to the same size.
- Long size groups show the first four templates with a **Show all N** disclosure, so a 29-label pack stays scannable in the ~230px rail.
- Built-in layouts and the blanks derived from pack sizes moved into a collapsed **Built-in stock** disclosure directly under the pack groups — nothing was removed. With no pack imported the section falls back to the previous flat built-in list.

## 2026-07-25 — Template Library redesign (P1–P3)

### Added
- **Label previews on every template card** — `src/lib/renderThumb.ts` renders a `LabelDocument` to a static SVG (`renderThumbSvg` / `thumbDataUri`) with no canvas, `Image` or bwip-js, so it is synchronous, cheap per card and runs in Node. Barcodes are stylized from a deterministic hash rather than encoded; previews are cached per entry and version. 19 smoke tests.
- **Search** across folders by template name, with match count, auto-expanded matching folders and its own no-results state.
- **Drag-and-drop import** — drop a zip on the library (filename picks or creates the folder) or on a folder row to import into it, with an accent ring marking the active target.
- **List / grid toggle** (kit `.segmented`), persisted per browser; grid is two-up with the preview on top.
- Per-folder overflow menu (Import here / Rename / Delete) using the existing `ContextMenu`, and kit `.empty` states at library and folder level.

### Changed
- One section label instead of the eyebrow + `h2` pair, matching the uppercase caption every other section in this rail uses; library is now a kit `.card` with hairline-separated rows instead of cards nested in a card.
- Import is the only filled button; **New folder** became a ghost disclosure. Helper text cut to one line, zip-naming detail moved to the CTA tooltip.
- Folder rows are one line again (rotating chevron, name, count, overflow menu) with hover, expanded and `:focus-visible` states; text glyphs replaced by the 16px SVG set used by `DesignRibbon`.
- Import shows a spinner in the CTA and `.skeleton` rows in the receiving folder. Folder errors render next to the folder controls instead of under Custom size.

### Notes
- Bulk multi-select (move/delete many templates) is deliberately deferred — it needs a move-between-folders API that `templateLibrary.ts` does not have, and has to define what happens to relay checkouts. See **[TEMPLATE-LIBRARY-UI.md](./TEMPLATE-LIBRARY-UI.md)**.

## 2026-07-24 — Template Library folder row no longer collides

### Fixed
- Folder rows in **Design → Template library**: the count badge, "Import here", chevron and "Rename"/"Delete" labels painted on top of each other in the ~230px rail — `.btn` is `white-space: nowrap` with no `flex-shrink: 0`, so a non-wrapping head squeezed every box below its text width and `.folder-title` collapsed to zero (folder name invisible). The head now wraps: name + count + chevron on row 1, date + actions on row 2.
- "New folder name" placeholder was clipped to "New folder ⌐" next to the **New folder** button. The input now takes the full row; placeholder shortened to "Folder name" so it no longer duplicates the button label.

### Docs
- **[TEMPLATE-LIBRARY-UI.md](./TEMPLATE-LIBRARY-UI.md)** — prioritized P0→P3 plan for the panel (P1–P3 not started, awaiting approval). Confirms the `57c752b` import-CTA copy is live; older copy in a screenshot means a stale browser tab.

## 2026-07-24 — Permanent Firebase Hosting UI

### Added
- Firebase Hosting on GCP project `a1-ramko-ai-agent` — permanent UI at **https://a1-ramko-ai-agent.web.app** (SPA rewrite to `index.html`).
- `firebase.json` · `.firebaserc` · npm scripts `deploy` / `deploy:web` (`build` + `firebase deploy --only hosting`).
- Docs (USER-GUIDE / STATUS / README): permanent URL, redeploy after GitHub push, honest note that master/relay still runs on the Mac.

## 2026-07-24 — Google OAuth setup finished (one manual step left)

### Added
- `npm run set-google-client-id -- <id>` — writes `VITE_GOOGLE_CLIENT_ID` into the gitignored `.env`, preserving comments. Rejects a pasted client secret and any non-Google-looking value.
- `.env` ships a blank, clearly-marked `VITE_GOOGLE_CLIENT_ID=` placeholder with the console link and required origins.

### Changed
- Govern → Activity now shows a **"Connect requires setup"** hint (with the exact command) instead of a bare disabled button, and states that relay → PrintTrace logging is unaffected.

### Fixed
- Stopped tracking `server/relay.config.json` and `server/data/ramko-state.json{,.lock}` — all three were listed in `.gitignore` but still committed, so the relay token and live serial counters were being pushed on every change.

### Notes
- Project `a1-ramko-ai-agent`: Sheets API, Drive API and OAuth branding confirmed enabled. Relay → PrintTrace verified end-to-end.
- Creating a Web OAuth client has no API — Console-only, so it stays manual (see STATUS.md).

## 2026-07-24 — MasterDataBaseGH PrintTrace + auto Users

### Added
- **MasterDataBaseGH** tabs: **PrintTrace** (searchable one-row-per-event print log), **Users** (roster upsert, no passwords), **README_TRACE** (how to search). Sheet1/Fastport untouched.
- **Govern → Advanced → Add user** — creates account, emits `user_created` audit, queues Sheet Users row; prints/logins auto-flush when Google/relay sync is live.
- Browser: `queueSheetUser` + debounced `scheduleSheetAutoSync` after print / user_create (admin Connect once).
- Relay: `server/sheets-sync.mjs` + `sheetsSync` in relay config — Mac `gcloud` (`it@ramko.com`) appends PrintTrace / upserts Users on every `POST /audit` (no SPA Client ID required for the Mac path).
- Default spreadsheet ID baked for MasterDataBaseGH; serial allocation remains relay-only.

## 2026-07-24 — Upload-when-working docs

### Docs
- **USER-GUIDE** / **README** / **STATUS**: John’s workflow — develop locally until it works, then commit + push via GitHub Desktop; push backs up code on GitHub and does not by itself refresh a Cloudflare quick tunnel. Relay token removed from STATUS (gitignored config only).

## 2026-07-24 — Google Sheets research-audit backup

### Added
- **Govern → Activity** (admin): Connect Google · Sync now · Open audit Sheet — durable off-Mac copy of the research audit in the admin’s Google account.
- `src/lib/googleSheetsAudit.ts` — GIS OAuth token client + Sheets append (id-deduped); columns match research CSV for sort/filter in Sheets.
- Config: `VITE_GOOGLE_CLIENT_ID` (`.env.example`); UI disabled with setup hints until configured. No client secret / no secrets in USER-GUIDE.
- Architecture notes in STATUS / USER-GUIDE: Sheets = backup/visibility; **serial allocation stays single-writer on the relay**. Drive `appDataFolder` left as phase 2.

## 2026-07-24 — Indefinite research audit (encrypted, admin)

### Added
- Append-only research log on the relay: `server/data/audit/research.jsonl` (+ yearly `audit-YYYY.jsonl`), separate from serials/parts state.
- Endpoints: `GET /audit/research` (paginated filters), `GET /audit/research/export`, `GET /audit/status`; `POST /audit` dual-writes recent ring + research JSONL.
- Per-event **AES-256-GCM** when `auditKey` / `AUDIT_KEY` (or relay `token`) is set; Bearer auth for read/export when `token` is configured.
- Soft size limit (`auditLimitBytes`, default 500MB) — admin alert in Govern + `/health.research`; **never auto-deletes**.
- Govern → Activity: **admin-only** research archive with login/print filters and CSV/JSON export; local recent remains a short cache.
- Login success/failure and print success/failure push detailed events (station, copies, serials, sku/part, printer target).

## 2026-07-24 — Master parts database (protected)

### Added
- **Master parts catalog** on the relay — live `server/data/parts-master.json` seeded from committed `server/seed/parts-master.csv` (~870 unique Part# / Description / Customer rows).
- Relay endpoints: `GET/PUT/POST /parts`, `PATCH/DELETE /parts/:id`, `POST /parts/import`, `GET /parts/export` (`Cache-Control: no-store`; token-gated when configured).
- **Govern → Parts DB** — spreadsheet-like editor with search, add/edit/delete, CSV import/export/paste, 30s + focus refresh; offline/stale blocks edits.
- Role permission `parts` for admin/designer; catalog never embedded in the static frontend bundle.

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
## 2026-07-24 — BarTender pack → durable Ramko templates

### Added
- Zip import picker: **Save all as Ramko templates** (idempotent ids from archive path)
- Govern → Saved labels: **Import BarTender zip → Ramko templates**
- Template gallery **My Ramko templates / Imported packs** (browser `localStorage`; mirrored to relay `/templates` when connected)
- `.btw` import attaches embedded preview PNG when present
- Docs: web setup (`npm run dev` + optional `npm run relay`) for browser template use without Tauri

## 2026-07-24 — Central relay: browser network print + shared serial numbers

### Added
- **Relay server** (`server/`, zero dependencies, `npm run relay`) — forwards ZPL/TSPL to a printer's raw port 9100 so any LAN browser prints without the desktop app, and serves one central `data/ramko-state.json` for shared state. Endpoints: `/health`, `/printers`, `/print`, `/serial/allocate`, `/serial/set`, `/serial`, `/templates`, `/audit`, `/state`.
- **Race-safe serial allocation** — single-writer mutex + temp-file/fsync/rename atomic writes + a state lock file, with the persist awaited before the reply. `npm run test:relay` fires 50 parallel allocations and asserts the union is unique and contiguous.
- **Data & Print → Central server** — relay URL, optional token, test connection with live status, shared-printer picker, and separate toggles for relay printing and shared serials.
- **Shared labels + audit** — check-ins mirror to the relay, **Govern → Saved labels → Pull shared labels** brings other stations' labels in, and audit entries are mirrored best-effort.

### Changed
- Network print now tries the relay before the desktop app's own socket (`sendViaNetwork` in `src/lib/printDispatch.ts`), so browser-only stations are no longer blocked with "needs desktop app".
- Serial allocation for print jobs goes through `allocateJobSerials`, which uses the central counter when shared serials are on. If the relay is unreachable in that mode it **blocks the print** rather than falling back to a local counter, because a duplicate barcode is worse than a stopped job. Printing itself still degrades gracefully to TCP / USB / Browser Print / download.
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
