# Thermal printer guide (Ramko Track)

Ramko sends **raw label language** to network/USB thermals, or **PDF** through your OS print driver.

## Quick pick

| Printer | Language in app | How to print |
|---------|-----------------|--------------|
| Zebra, many SATO/network | **ZPL** | Desktop **Print labels** or TCP :9100 |
| Godex, TSC | **TSPL** | Desktop **Print labels** or TCP :9100 |
| Honeywell (ZPL mode) | **ZPL** | TCP :9100 |
| Brother, Dymo, office laser, etc. | — | **PDF batch** → OS print |
| Zebra USB (with agent) | **ZPL** | **Zebra Browser Print** or Auto |

**No Seagull binary drivers.** Pick a model under **Data & Print → Printer model** (ZD421, ZT411, TE210, G500, CL4NX, PC42t, …). That sets language, DPI, and port hints. Catalog lives in `src/lib/thermalPrinters.ts`.

### Zebra Windows / macOS drivers

1. Open **Data & Print → Set up Zebra drivers**.
2. Install [Zebra Setup Utilities](https://www.zebra.com/us/en/support-downloads/software/printer-software/zebra-setup-utilities.html) (or your model’s ZDesigner package).
3. Set printer language to **ZPL II**.
4. Run **`npm run tauri:dev`**, click **Refresh list**, pick the installed printer.
5. Connection → **OS / Zebra driver** → **Print via Zebra/OS driver**.

Also supported: network **:9100** (no OS driver) and [Zebra Browser Print](https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html) for the web UI.

## Data & Print → Thermal printer

1. Choose **Printer model** (or set language manually).
2. Set **Connection**:
   - **Auto** — OS driver → TCP → USB serial → Browser Print → download
   - **OS / Zebra driver** — installed printer name (desktop)
   - **Network IP** — `192.168.x.x`, port **9100**
3. Click **Print labels**.

### Desktop app (`npm run tauri:dev`)

Required for **network TCP**, watch folder, and REST print API. Sends ZPL, TSPL, or raw `.zpl`/`.tspl` watch drops without forcing ZPL validation on TSPL.

### Browser (`npm run dev`)

- **Network :9100** — Vite mounts `POST /__ramko/print`, a loopback-only Node bridge that forwards ZPL/TSPL to a private LAN printer. The main **Print labels** button uses it when you are not in the desktop app. Standalone: `npm run print-bridge`.
- **USB serial** — Chrome/Edge **Web Serial**; pick the printer when prompted; try baud **9600** or **115200**.
- **Zebra Browser Print** — install [Zebra Browser Print](https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html); keep agent running.
- **Fallback** — downloads `.zpl`/`.tspl` you can send with vendor tools, or `scripts/test-print.ps1`.

### PDF (any connected printer)

**Export files → PDF batch** produces one page per label at exact size. Print from the OS to **any** driver (Brother, Rollo, office printers, “Print to PDF”, etc.).

## Troubleshooting

| Issue | Fix |
|-------|-----|
| TCP connection refused | Printer IP wrong, Wi‑Fi guest isolation, or not port 9100 |
| Garbage on label | Wrong language (ZPL vs TSPL) |
| TSPL failed over TCP (old build) | Update app — TSPL no longer validated as ZPL |
| Browser can’t TCP | Use `tauri:dev` or USB serial |
| USB serial empty | Wrong baud; try 9600, 115200; some printers need vendor driver + share |
| Barcodes wrong size | Match **DPI** in Inspector to printer (203 vs 300) |

## DPI

Set label **DPI** in the right panel to match the printer (203 common on Zebra 4″, 300 for small text). Pre-flight warnings flag quiet-zone issues before print.
