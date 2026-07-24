# Ramko Track

**A modern, fair-licensed, traceability-first alternative to BarTender (Seagull Scientific)** — label & barcode design plus print automation for **Windows desktop + Web** from one codebase.

## Why

BarTender is powerful but people leave it because of **printer-based licensing**, **forced subscriptions**, and **support locked behind maintenance contracts**. Ramko Track removes that pain:

- **No printer-based licensing — ever.** Per-user / perpetual options.
- **Local-first.** Templates are plain JSON; no account needed to design or print.
- **One codebase → Windows + Web** (Tauri v2 + React), mobile later.
- **Traceability built in:** serialization, print logs, reprint, GS1/UDI/GHS.
- **Standards-based printing:** ZPL / EPL / TSPL + exact-size PDF; OS drivers + Zebra Browser Print.

## Status

Planning. See **[PLAN.md](./PLAN.md)** for the full research, competitive analysis, architecture, tech stack, and phased roadmap.

## Planned stack

Tauri v2 (Rust) · React + TypeScript + Vite · Konva.js (canvas) · bwip-js (100+ barcode symbologies) · pdf-lib · SheetJS · custom ZPL/TSPL/EPL emitter.

## Roadmap (short)

- **Phase 0** — scaffold + label model + PNG/PDF export
- **Phase 1 (MVP)** — WYSIWYG designer + CSV/Excel merge + print → *replaces Starter/Pro*
- **Phase 2** — ZPL/TSPL raw printing + watch-folder/REST automation → *replaces Automation*
- **Phase 3** — central template mgmt, versioning, SSO, audit → *replaces Enterprise*
- **Phase 4** — GS1/UDI/GHS compliance packs, RFID, mobile

## License

TBD.
