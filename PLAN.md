# Ramko Track — Research & Build Plan

**A modern, fair-licensed, traceability-first alternative to BarTender (Seagull Scientific).**

Targets: **Windows desktop + Web** from one codebase (mobile later).
Status: planning doc. Working name: **Ramko Track**.
Last updated: 2026-07-23.

---

## 0. TL;DR (the thesis)

BarTender is powerful and reliable, but people are actively looking for a way out because of **printer-based licensing**, **forced subscription migration**, and **support held hostage behind a maintenance contract**. Nobody complains that the label engine is bad — they complain about the *business model* and *lock-in*.

**Ramko Track wins by removing the pain, not by out-featuring the engine on day one:**

1. **No printer-based licensing. Ever.** Per-user or perpetual. A dead printer or a test print never locks you out.
2. **Local-first, own your data.** Templates are plain JSON files. No account required to design or print.
3. **One codebase → Windows desktop *and* web** (and mobile later) via Tauri v2 + React.
4. **Traceability-first ("Track").** Serialization, print logs, reprint, UDI/GS1/GHS, optional cloud audit trail — built in, not upsold.
5. **Standards-based printing.** Emit ZPL / EPL / TSPL + exact-size PDF; use OS drivers + Zebra Browser Print. No proprietary 4,000-driver moat needed.
6. **Fair, transparent pricing** with a genuinely usable free tier and support that isn't ransomed.

> **Reality check:** BarTender's real moat is its 4,000+ tuned printer drivers and 20+ years of enterprise integrations. We do **not** beat that head-on. We win the **mid-market** (small/medium manufacturers, warehouses, labs, clinics, food/bev) that feels overcharged and locked in — which, given your industrial app portfolio, is exactly your world.

---

## Table of contents

1. [What BarTender is (the target)](#1-what-bartender-is-the-target)
2. [Why people want to leave (the wedge)](#2-why-people-want-to-leave-the-wedge)
3. [Competitive landscape](#3-competitive-landscape)
4. [The market gap & our positioning](#4-the-market-gap--our-positioning)
5. [Feature scope (MVP → Enterprise)](#5-feature-scope-mvp--enterprise)
6. [Technical architecture](#6-technical-architecture)
7. [Recommended tech stack](#7-recommended-tech-stack)
8. [Phased roadmap](#8-phased-roadmap)
9. [Business & licensing model](#9-business--licensing-model)
10. [Risks & mitigations](#10-risks--mitigations)
11. [Immediate next steps](#11-immediate-next-steps)
12. [Sources](#12-sources)

---

## 1. What BarTender is (the target)

BarTender by Seagull Scientific is the de-facto industry standard for label/barcode **design + print automation** in manufacturing, logistics, and healthcare. Four editions, now **subscription-first** (perpetual licenses are being force-migrated via the "License Flex Program", effective changes around July 1, 2025):

| Edition | On-prem price (approx.) | What it unlocks |
|---|---|---|
| **Starter** | **$199/yr** | Basic design + print; single user (Workstation license only) |
| **Professional** | **$299/yr** | + Data-driven design, entry forms, DB connectivity; single or unlimited users |
| **Automation** | **$575/yr** | + Print automation: 70+ triggers, File Drop, REST API, TCP socket, DB monitoring, .NET SDK; printer-based |
| **Enterprise** | Contact sales | + Centralized template mgmt, version control, audit trail, security/SSO, Intelligent Templates |
| **BarTender Cloud** | **$390–$1,750/yr** | Browser designer + cloud print; now **per-printer only** |

**Feature pillars to be aware of (this is what we're benchmarking against):**

- **Designer:** true WYSIWYG, text/shapes/images, 100+ barcode symbologies, RFID encoding, Intelligent Templates (one template adapts by data).
- **Data:** CSV/Excel/Google Sheets, SQL/Oracle/SAP, ODBC; serialization (numeric, alphanumeric, hex, custom).
- **Automation (the money-maker):** watch folders (drop CSV/XML/JSON → auto-print), REST API, TCP/IP socket, email triggers, DB monitoring, 70+ actions, reprint of lost/damaged labels.
- **Management (Enterprise):** single source of truth, check-in/checkout, revision control, approvals, SSO/OIDC, audit.

---

## 2. Why people want to leave (the wedge)

Direct from user forums (Spiceworks, Epicor users, Trustpilot) and reseller notices:

- **Printer-based licensing is hated.** Licenses are tied to *printer name*; a **license can take ~a week to expire**. Replace a dead printer, or test a label from a different PC, and you **consume/lock a license** — sometimes halting shipping/receiving until support intervenes. Multiple reports of **2–3 day waits** to get a printer unlocked.
- **Support is gated behind a paid maintenance contract.** Trustpilot: a user was refused a **2-minute license reactivation** after a hard-drive failure unless they bought a support contract for "several hundred pounds." Another: "$700 lifetime" license that became unusable without paying again.
- **Forced perpetual → subscription migration.** Customers on BarTender 2019/older must convert to subscription to add printers, upgrade editions, or renew maintenance. Price adjustments on top.
- **Upgrade sticker shock.** e.g., going from 15 → 20 automation licenses quoted at ~£6,700.
- **Operational fragility.** Software can lock the printer if another app touches it; DB connection errors cause downtime.

> **Everything above is a business-model / lock-in problem, not an engine problem.** That's our opening.

---

## 3. Competitive landscape

| Product | Vendor | Model / licensing | Strengths | Weaknesses (our openings) | Cloud | Free tier |
|---|---|---|---|---|---|---|
| **BarTender** | Seagull Scientific | Subscription; **printer-based** (Automation/Enterprise) | Powerful, reliable, widest driver + integration support | Printer lock, support-hostage, forced subs, price | No* | No |
| **Loftware NiceLabel** | Loftware (acq. 2021) | Subscription | Cloud-first, modern web designer, governance/approvals/versioning; strong in pharma/food/retail | Pricey; complexity; slow support (per TEKLYNX' own switch pitch) | Yes | No |
| **Loftware Spectrum** | Loftware | Enterprise | Multi-site, SAP/Oracle, regulatory at scale | Heavy, enterprise-only | Optional | No |
| **TEKLYNX** (CODESOFT / LABELVIEW / LABEL MATRIX / SENTINEL / CENTRAL) | TEKLYNX | **Concurrent-user** (not printer-based) | 4,000+ drivers, responsive support, familiar Windows UI; SENTINEL = watch-folder automation | Windows-only feel, dated UX, still commercial | Hybrid | No |
| **ZebraDesigner** | Zebra | Free (Essentials) / paid (Pro) | Best for **Zebra-only**, free entry | Zebra hardware focus, limited breadth | No | **Yes** |
| **Open source / indie** (gLabels, Zint, Print Design Pro, BarcodeLabelGen, LabelPrint, Thermalith, thermoprint) | Various | FOSS | Local-first, browser/Konva canvas, CSV batch, no account; Zint = 50+ symbologies engine | Immature, single-maintainer, narrow printer support, no automation/governance | Mixed | Yes |

**Key reads:**
- TEKLYNX explicitly markets *against* NiceLabel/BarTender licensing pain ("concurrent users, not printer-based," "no forced migrations," "responsive support"). That messaging validates our wedge — but they're still closed, Windows-centric, and not local-first/modern.
- A **2026 wave of indie/OSS local-first browser label tools** (Konva canvas + bwip-js + CSV batch, Web Bluetooth/WebUSB/TSPL printing) proves the *technical pattern* is very achievable — but they're tiny, hobby-grade, and lack automation, governance, and traceability. That's the whitespace.

---

## 4. The market gap & our positioning

```
             Enterprise / governed / expensive
                 (Loftware Spectrum, NiceLabel LMS, BT Enterprise)
                              ▲
                              │
   Closed / Windows-only      │      ██  RAMKO TRACK  ██
   (TEKLYNX, ZebraDesigner)   │      modern · cross-platform · fair-licensed
                              │      traceability-first · local-first
                              │
                              ▼
             Hobby / OSS / narrow (gLabels, Zint, indie browser tools)
```

**Positioning statement:** *"BarTender-class label design and print automation, without printer-based licensing, without the support ransom, on Windows and the web — with traceability built in."*

**Ideal first customers (your backyard):** small/medium **manufacturers, machine shops, control-panel builders, warehouses, QA labs, food/bev, clinics** — teams running Zebra/Godex/SATO/Brother thermal printers who need GS1/UDI-quality labels + CSV/DB-driven batch printing, and who wince at BarTender renewal quotes.

---

## 5. Feature scope (MVP → Enterprise)

Mapped to the BarTender edition each phase displaces:

### MVP (replaces **Starter + Professional**)
- WYSIWYG, **mm/inch-precise** canvas designer (drag/resize/rotate/align/snap/rulers/grid, layers, undo/redo).
- Elements: **text** (rich, auto-fit), **image**, **shapes/lines**, **barcodes** (1D + 2D), **QR**, **tables**, **date/time**, **counter/serial**.
- **100+ symbologies** via bwip-js (Code128, GS1-128, EAN/UPC, ITF-14, DataMatrix, **GS1 DataMatrix**, QR, GS1 QR, PDF417, DataBar…).
- Template save/load as **plain JSON** (`.ramko` = zipped JSON + assets). Import/export.
- **Variable data:** `{{field}}` tokens in any text/barcode/QR/table cell.
- **Data merge:** CSV / Excel (XLSX) → one label per row; **serialization** (numeric/alpha/hex/custom, with padding & step).
- **Print outputs:** exact-size **PDF** (300/600 DPI) for laser/inkjet sheet labels + browser print; native OS print on desktop.
- Label stock presets (Avery-style sheets + common thermal roll sizes) + custom.

### Phase 2 (replaces **Automation** — the money-maker)
- **Native printer-language emit:** **ZPL** (Zebra), **EPL**, **TSPL** (TSC/Godex), so barcodes render *on the printer* (fast, crisp) instead of as bitmaps.
- **Raw printing paths:** Zebra Browser Print (web), Windows raw spooler / Generic-Text (desktop), direct **TCP :9100**, **serial/USB** (Tauri Rust plugins), **Web Bluetooth/WebUSB** for portable thermal.
- **Print service** (headless): **watch folder** (drop CSV/XML/JSON → auto-print), **REST API**, **TCP socket** trigger.
- **DB connectors:** SQL Server / Postgres / MySQL / ODBC / Excel-online / Google Sheets; print-time filters.
- **Print-time forms** (operator enters lot/qty), **reprint** + **print log**.

### Phase 3 (replaces **Enterprise**)
- Centralized template **library + version control** (check-in/out, revisions, diff, approvals).
- **RBAC + SSO/OIDC**, full **audit trail**.
- **Cloud print** + multi-site; sandbox/test env.

### Phase 4 (traceability & compliance packs — our signature)
- **GS1 toolkit:** AI builder/validator (01 GTIN, 10 lot, 17 expiry, 21 serial…), check-digit calc, FNC1 handling.
- **UDI (FDA/EU MDR)** helper: DI+PI, GUDID-friendly export, HIBC option.
- **GHS** chemical pictogram library + hazard templates.
- **Serialization/track-and-trace ledger**, barcode **ANSI/ISO grade hints** & quiet-zone/DPI pre-flight, **RFID** encoding, mobile (Tauri mobile / PWA).

---

## 6. Technical architecture

### 6.1 One codebase → Web + Windows desktop
**Tauri v2** (Rust core + system WebView2 on Windows) wraps the same **React** web app.
- Web build = pure browser app (PDF export, Zebra Browser Print, WebUSB/Bluetooth).
- Desktop build = same UI + **Rust commands** for privileged I/O: raw spooler printing, serial/USB, TCP :9100, filesystem watch folders, local DB.
- Why Tauri over Electron: ~8–15 MB vs 150 MB bundles, ~65 MB vs ~210 MB RAM, native Rust for **safe raw USB/serial buffer handling** (no GC pauses mid print job), explicit capability permissions, and a path to **mobile** later. Trade-off: backend is Rust (worth it for hardware I/O).

### 6.2 The label document model (single source of truth)
One JSON model drives screen, PNG, PDF, and printer-language output (true WYSIWYG). Sketch:

```jsonc
{
  "version": 1,
  "unit": "mm",
  "size": { "w": 100, "h": 50 },
  "dpi": 300,
  "stock": "zebra-4x2-roll",
  "dataSources": [{ "id": "ds1", "type": "csv", "ref": "batch.csv" }],
  "serials": [{ "id": "sn", "kind": "numeric", "start": 1, "step": 1, "pad": 6 }],
  "elements": [
    { "type": "text", "x": 4, "y": 4, "w": 60, "h": 8,
      "value": "{{product_name}}", "font": "Inter", "size": 10, "bold": true },
    { "type": "barcode", "x": 4, "y": 16, "w": 50, "h": 20,
      "symbology": "gs1datamatrix",
      "value": "(01){{gtin}}(17){{expiry}}(10){{lot}}(21){{sn}}",
      "humanReadable": true },
    { "type": "image", "x": 70, "y": 4, "w": 26, "h": 26, "ref": "logo.png" }
  ]
}
```

### 6.3 Rendering engine
- **Konva.js** (via `react-konva`) for the interactive canvas: drag/resize/rotate/snap/layers. Proven by multiple 2026 tools for exactly this.
- **One render function** maps the doc model → Konva (screen), → high-DPI canvas (PNG), → **exact-size PDF** (`pdf-lib`), and → printer language (ZPL/TSPL emitter). Screen == export == print.

### 6.4 Barcode engine
- **bwip-js** (MIT, 0 deps, ~810k weekly downloads, **100+ symbologies incl. GS1 DataMatrix / GS1-128 / GS1 QR / DataBar**). Renders to canvas/SVG/PNG in browser and Node. This single library covers essentially all of BarTender's symbology list.

```js
import { toCanvas } from 'bwip-js';
toCanvas(canvasEl, {
  bcid: 'gs1datamatrix',
  text: '(01)00012345678905(17)261231(10)LOT42(21)000123',
  scale: 3, includetext: true, parsefnc: true,
});
```

### 6.5 Printing paths (the hard, important part)
| Target | Web build | Desktop build (Tauri/Rust) |
|---|---|---|
| **Laser/inkjet sheet labels** | Exact-size **PDF** → browser print | PDF → OS print / silent spool |
| **Zebra thermal (ZPL)** | **Zebra Browser Print** agent (localhost:9100/9101) | Raw spool via Generic-Text driver **or** direct **TCP :9100** |
| **TSC/Godex/SATO (TSPL/EPL)** | Web Bluetooth / WebUSB (where supported) | **Serial/USB** via `tauri-plugin-serialplugin`; TCP :9100 |
| **Portable Bluetooth thermal** | Web Bluetooth (Chrome/Edge) | Native BLE |

Notes: raw WebUSB on Windows often hits "Access Denied" (spooler claims the device) — so on **web** we lean on **Zebra Browser Print** for Zebra and Web Bluetooth for portables; on **desktop** we own the raw path in Rust (robust). We emit **ZPL/TSPL** so codes render on-printer (fast, crisp) rather than as slow bitmaps.

### 6.6 Automation service (Phase 2)
A headless service (Tauri sidecar / Rust or a small Node service) exposing:
- **Watch folders**: drop `*.csv|*.xml|*.json` → map fields → print. (BarTender's #1 automation pattern.)
- **REST API**: `POST /print { templateId, rows[], printer }`.
- **TCP socket** trigger for legacy line equipment.

### 6.7 Cloud (optional, Phase 3+, keep local-first by default)
Node/TypeScript API + **Postgres** for team template library, versioning, audit, cloud print. Local-first stays the default; cloud is opt-in, never required to design/print.

---

## 7. Recommended tech stack

| Layer | Choice | Why |
|---|---|---|
| Shell | **Tauri v2** (Rust) | Tiny, native raw print / USB / serial, WebView2 on Win, one codebase → Win+Web(+mobile) |
| UI | **React + TypeScript + Vite** | Fast, huge ecosystem, same code web+desktop |
| Canvas | **Konva.js** (`react-konva`) | Interactive WYSIWYG, snap/layers/transform |
| Barcodes | **bwip-js** (MIT) | 100+ symbologies incl. all GS1; browser + Node |
| PDF | **pdf-lib** | Exact-size, vector, 300/600 DPI |
| Spreadsheet | **SheetJS (xlsx)** + PapaParse | Excel/CSV data merge |
| Printer langs | **Custom ZPL/EPL/TSPL emitter** | Render on-printer; standards-based (no driver moat) |
| Raw I/O (desktop) | Rust: raw spooler, `tauri-plugin-serialplugin`, TCP :9100 | Safe, fast hardware access |
| Raw I/O (web) | **Zebra Browser Print**, Web Bluetooth, WebUSB | No-install-ish web printing |
| Styling | Tailwind CSS | Speed |
| Local storage | SQLite (desktop) / IndexedDB (web) | Templates, print log, offline |
| Cloud (later) | Node + Postgres | Team mgmt, audit, cloud print |
| Licensing | Offline-capable key + optional cloud activation (**never printer-locked**) | Directly answers the #1 complaint |

---

## 8. Phased roadmap

> Estimates assume 1 focused dev; compress with help. Each phase is shippable.

**Phase 0 — Skeleton (≈1 week)**
Tauri v2 + React + Vite scaffold; define the label doc model; render text + rectangle on an mm-precise canvas; export PNG + exact-size PDF. Git + README + CI.

**Phase 1 — MVP designer (≈4–6 weeks) → replaces Starter/Pro**
Full WYSIWYG (text/image/shape/table/barcode/QR/serial), snap/align/layers/undo, stock presets, JSON template save/load, `{{field}}` variables, **CSV/Excel merge + batch PDF**, browser + OS print. *Ship as free tier.*

**Phase 2 — Printing + automation (≈6–8 weeks) → replaces Automation**
ZPL/TSPL/EPL emitter; Zebra Browser Print + Windows raw spool + TCP :9100 + serial/USB; **watch folder + REST API** print service; SQL/ODBC connectors; print-time forms; reprint + print log. *First paid tier.*

**Phase 3 — Management (≈6–10 weeks) → replaces Enterprise**
Central template library, version control, approvals, RBAC + SSO/OIDC, audit trail, optional cloud print/multi-site.

**Phase 4 — Traceability & compliance (ongoing) → our signature**
GS1 AI builder/validator, UDI/GS1/HIBC, GHS pictograms, barcode grade/pre-flight, RFID, serialization ledger, mobile.

---

## 9. Business & licensing model

The product **is** the anti-BarTender licensing story:
- **Free tier:** full designer + PDF/browser print + CSV merge (kills ZebraDesigner-Essentials and the indie tools; great funnel).
- **Pro (per user, perpetual option):** ZPL/TSPL raw printing, DB connectors, print-time forms. *No printer-based licensing — ever.*
- **Automation (per site or per user):** watch folder + REST API + socket triggers + reprint/log.
- **Enterprise:** central mgmt, versioning, SSO, audit, cloud/multi-site.
- **Support is included at every paid tier** (never ransom a license reactivation). Offer perpetual + optional cloud — don't force subscription.
- Templates are **open JSON** → "no lock-in" is a feature, not a bug.

---

## 10. Risks & mitigations

| Risk | Mitigation |
|---|---|
| **Printer driver breadth** (BarTender's real moat: 4,000+) | Sidestep: emit standard **ZPL/EPL/TSPL** + use OS drivers + Zebra Browser Print. Grow a tested-printer matrix over time. |
| Raw USB on web is flaky (Windows spooler claims device) | Web = Zebra Browser Print + Web Bluetooth; desktop owns raw path in Rust/TCP. |
| Rust learning curve (Tauri backend) | Keep Rust to thin I/O commands; all app logic in TS. Rust I/O snippets are small & well-trodden. |
| Compliance liability (UDI/GS1/GHS) | Provide *validated building blocks & pre-flight*, with explicit "you own regulatory compliance" disclaimer (as GS1 itself states). |
| Scope creep (BarTender is 20 yrs deep) | Ruthless phase gates; win mid-market first; automation before enterprise governance. |
| Barcode print quality / verification | Emit on-printer codes; add DPI/quiet-zone/grade pre-flight warnings; recommend 300/600 DPI thermal-transfer. |

---

## 11. Immediate next steps

**As of 2026-07-23** — Phase 0–1 designer and most Phase 2 automation are in the repo. See **`STATUS.md`** and **`CHANGELOG.md`** for the live checklist.

1. **Real printer validation** — Zebra (ZPL over TCP/Browser Print) and Godex/TSC (TSPL v1 download).
2. **Windows desktop** — `npm run tauri:build` smoke test on primary target OS.
3. **Lock v1 printer matrix** — document tested models/DPI; fix emitter quirks from hardware.
4. **Phase 2 remainder** — SQL/ODBC or Google Sheets connector; EPL if needed for legacy printers.
5. **Phase 4 depth** — expand UDI/GHS template packs beyond GS1 AI builder + pre-flight.

> Repo: [github.com/JohnCavazos1/Ramko-Track](https://github.com/JohnCavazos1/Ramko-Track). Dogfood on one internal label line before enterprise features.

---

## 12. Sources

Pricing/editions/licensing: bartendersoftware.com/product/pricing, Seagull Support Portal FAQ, Jarltech price-adjustment notice, IPSi License Flex datasheet.
Pain points: Spiceworks ("Seagull Scientific BarTender", "An Alternative To BarTender"), Epicor users forum (NiceLabel vs BarTender), Trustpilot BarTender reviews.
Competitors: rfid.me label-design overview, TEKLYNX NiceLabel-comparison + SENTINEL, zipdo/gitnux VDP comparisons, Krowdbase alternatives.
Tech: bwip-js (metafloor/npm), Zebra Browser Print dev portal + user guide, Tauri vs Electron (dev.to, alanregaya.dev, tech-insider 2026), tauri-plugin-serialplugin; indie/OSS refs: Print Design Pro, BarcodeLabelGen, LabelPrint, Thermalith, thermoprint, Zint.
Standards: GS1 US UDI implementation guideline + quick-start, FDA 21 CFR Part 830/801, arrsys UDI guide, GHS labeling guidance.
