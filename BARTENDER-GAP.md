# Ramko Track vs BarTender — what’s missing

Honest gap list for displacing Seagull **BarTender**. Sources: Ramko `STATUS.md` / `PLAN.md`, BarTender Getting Started (2022), resource library, Track & Trace 12.3 guide.

**Positioning:** match mid-market **Starter / Professional** print workflows first; do **not** chase Enterprise Cloud + Track & Trace until core print is rock-solid.

Related: [BARTENDER-IMPORT.md](./BARTENDER-IMPORT.md) · [THERMAL-PRINT.md](./THERMAL-PRINT.md) · [PLAN.md](./PLAN.md)

---

## Snapshot

| BarTender tier | Ramko today |
|---|---|
| **Starter / much of Professional** | Strong overlap: design, CSV/Excel merge, PDF/ZPL/TSPL, basic forms, print log |
| **Automation** | Partial: watch folder + REST print API; missing DB live links, integration builder, SDK |
| **Enterprise / Cloud / Track & Trace** | Mostly missing: Librarian, SSO, Portal, item-level tracking |

**Wedge we already have:** no printer-based license lock, open `.ramko.json`, web + Windows from one codebase, GS1 helper + pre-flight started.

---

## Already close (keep / harden)

| Capability | Notes |
|---|---|
| WYSIWYG designer | Canvas, layers, undo, stocks, templates |
| Barcodes + variables | bwip-js, `{{field}}`, serial, datetime |
| Batch from CSV/Excel | Batch panel |
| ZPL / TSPL / PDF / TCP / Browser Print | Hardware validation still open |
| Watch folder + `POST /v1/print` | Desktop (Tauri) |
| Print log + reprint | localStorage |
| BarTender import paths | BTXML / ZPL good; `.btw` best-effort |

---

## Missing — P0 (must before claiming “production”)

| Gap | BarTender has | Ramko |
|---|---|---|
| Real Zebra ZPL validation | Drivers + years of field tuning | Generated ZPL; **not** hardware-proven |
| Real Godex/TSC TSPL validation | Drivers / native emit | TSPL v1; **not** hardware-proven |
| Windows desktop build smoke | Primary platform | `tauri:build` on Windows not verified |
| Native ODBC / SQL Server driver | In-process DB | **HTTP JSON/SQL + local CSV table** (middleware for real SQL) |
| Full OIDC SSO | Enterprise IdP | **PIN login + SSO authorize kickoff** (token exchange needs host) |
| Official UN GHS art | Licensed artwork | **Improved diamond SVGs** (not licensed UN art) |
| Pixel-perfect `.btw` | Native | **Zlib inflate + string extract** — fields/captions recovered; layout still stacked (see BARTENDER-IMPORT.md) |

---

## Missing — P1 (Automation / Professional parity)

| Gap | BarTender has | Ramko |
|---|---|---|
| **SQL / ODBC / live DB** | Database Connection Setup, record picker, filters | CSV/XLSX file load only |
| Google Sheets / cloud sheets | Connectors | Not built |
| **Rich print-time forms** | Form designer, controls, linked fields | Simple operator prompts |
| **EPL** emitter | Common for older thermal | Not built |
| Windows **raw named-printer** spooler | Drivers by Seagull + OS print | **OS / Zebra driver path** (desktop) + TCP / Browser Print / PDF |
| WebUSB / Web Bluetooth portable | Supported paths | Partial / planned |
| TSPL **images** + richer fonts | Full printer-language path | Text/barcode-focused TSPL |
| Integration Builder–class triggers | Email, schedule, DB monitor, 70+ actions | Watch + REST only |
| **.NET / SDK** automation | First-class | Not planned as BT clone; REST is the API |
| Full **BTXML script runner** | Automation scripts | Import BTXML responses; no full command suite |
| Symbology → native ZPL | Tuned command map | Some types fall back to Code 128 (`^BC`) |
| Italic/underline on printer | Often via fonts/commands | Preview/PDF only for some styles |
| Headless Rust ZPL **images** | Full jobs | Images skipped in headless path |

---

## Missing — P2 (designer polish)

| Gap | BarTender has | Ramko |
|---|---|---|
| **Table** element (dynamic rows) | Yes | Not built |
| Text **auto-fit** | Yes | Not built |
| **Multi-select** + align to selection | Yes | **Done** — Shift+click, ⌘A, move together, align L/C/R/T/M/B, multi delete/copy |
| **Intelligent Templates** (rules, conditional objects) | Yes | Fixed layout + variables |
| `.ramko` **zip** package (JSON + assets) | `.btw` package | Plain `.ramko.json` |
| Pixel-perfect **`.btw`** import | Native format | Decompresses streams for fields; no geometry — use BTXML/ZPL |
| Import of DB links, forms, RFID, exact fonts | In `.btw` | Not imported |

---

## Missing — P3 (Enterprise / Cloud / Track)

| Gap | BarTender has | Ramko |
|---|---|---|
| **Librarian** (check-in/out, revisions, rollback) | Yes | **Local library** (Govern tab) — versions in browser storage; not shared SQL yet |
| Central **System Database** + enterprise print history | SQL Server | Local print log + audit CSV + print queue |
| **Administration Console** / RBAC | Yes | **PIN + roles** (admin/designer/operator/viewer) — local, not SSO |
| **SSO / OIDC** + full audit trail | Enterprise | Audit trail **yes** (local); SSO **not** built |
| **Intelligent Templates** | Conditional objects | **Lite** — `visibleWhen` rules on objects (print/export/canvas dim) |
| **ERP / WMS** deep connectors | ODBC/SAP/etc. | **HTTP JSON/CSV fetch** bridge (Govern → Data & Print) |
| Process automation builders | Integration Builder | **Rule builder** (triggers/actions) — local config |
| Print queue / retries | Enterprise queues | **Local queue** with backoff drain (desktop TCP) |
| **Print Portal** (operator web print farm) | IIS-hosted | Designer web app ≠ Portal product |
| **RFID** / magnetic stripe / smart card | Encoder objects | Not built |
| Plastic **card** document workflows | Yes | Label-focused |
| Email alerts on print/errors | Yes | Not built |
| BarTender **Cloud** (virtual print queue, long history, multi-page Intelligent Forms) | Yes | N/A |
| **Track & Trace** product (item ledger, ERP/WMS APIs, mobile logistics, analytics) | BT Track & Trace 12.x | **Local item ledger** (Govern) + CSV/JSON ERP export; not hosted WMS/mobile |
| Full **UDI / GHS** compliance packs | Helpers / packs | **UDI builder + GHS presets/templates** (Govern); GUDID field export; pictograms are simplified SVGs |
| Drivers by Seagull–class catalog (~thousands of models) | Moat | **Popular thermal catalog** (Zebra/TSC/Godex/SATO/Honeywell/…) → ZPL/TSPL raw — not binary Seagull drivers |

---

## Catch-up order (recommended)

1. **P0** — Real Zebra + Godex/TSC + Windows build  
2. **P1** — SQL/ODBC, richer forms, EPL or Windows raw spool, harden print paths  
3. **P2** — Tables, auto-fit, multi-select, Intelligent-Template–lite rules, `.ramko` zip  
4. **P3** — Only if buyers need governance / RFID / true item Track & Trace  

Do **not** block shipping on Printer Portal, Cloud queue, or BT Track & Trace APIs unless a customer deal requires them.

---

## External references

- [Getting Started with BarTender (PDF)](https://seagull-documentation.s3.us-west-2.amazonaws.com/getting-started-manuals/11-3/GSMEnu.pdf)  
- [BarTender resource library](https://www.bartendersoftware.com/resources/library)  
- [Support — Getting Started](https://support.seagullsoftware.com/hc/en-us/articles/9926265797143-Getting-Started-with-BarTender-Software)  
- Online help: https://help.seagullscientific.com  

Last updated: **2026-07-23**
