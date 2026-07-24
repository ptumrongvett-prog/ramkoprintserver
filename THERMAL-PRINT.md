# Thermal printer guide (Ramko Track)

Ramko sends **raw label language** to network/USB thermals, or **PDF** through your OS print driver.

## Quick pick

| Printer | Language in app | How to print |
|---------|-----------------|--------------|
| Zebra, many SATO/network | **ZPL** | Desktop **Print labels**, TCP :9100, or **relay** |
| Godex, TSC | **TSPL** | Desktop **Print labels**, TCP :9100, or **relay** |
| Honeywell (ZPL mode) | **ZPL** | TCP :9100 |
| Brother, Dymo, office laser, etc. | — | **PDF batch** → OS print |
| Zebra USB (with agent) | **ZPL** | **Zebra Browser Print** or Auto |

**No Seagull binary drivers.** Pick a model under **Data & Print → Printer model** (ZT510 default, ZT411, ZD421, TE210, G500, CL4NX, PC42t, …). That sets language, DPI, and port hints. Catalog lives in `src/lib/thermalPrinters.ts`. OS / relay names matching `/ZT510/i` soft-select this profile automatically.

### Zebra Windows / macOS drivers

**Requires the desktop app.** A browser at `localhost:1420` or a Cloudflare URL cannot see installed OS printers — Print stays blocked until you run Tauri.

Desktop **How to print** defaults to **Installed OS / Zebra driver** (auto-refresh + soft-select ZT510 when present). Browser sessions default to **Network** via the central relay.

1. Install [Zebra Setup Utilities](https://www.zebra.com/us/en/support-downloads/software/printer-software/zebra-setup-utilities.html) / ZDesigner (Windows) or add the printer via **System Settings → Printers & Scanners** (Mac).
2. Set printer language to **ZPL II** when the driver asks.
3. Launch the desktop app: **`npm run tauri:dev`** (dev) or the built `.app` from **`npm run tauri:build`**.
4. **Data & Print** — **How to print** already defaults to **Installed OS / Zebra driver** in the desktop app (and auto-refreshes / soft-selects ZT510 when present).
5. If needed, click **Refresh OS printers**, pick the queue (often `ZT510`, `Zebra_ZT510`, or `ZDesigner_ZT510`), then **Print**.

#### Mac + ZT510 (CUPS / `lp`)

1. Power on the ZT510 (USB or network) and install any Zebra Mac package you use, **or** add it as a printer in **System Settings → Printers & Scanners** (IPP/LPD/`socket://printer-ip:9100` raw queue is fine).
2. Confirm the queue exists in Terminal: `lpstat -e` (modern macOS) — you should see a name containing `ZT510` or `Zebra`.
3. From the repo: `npm run tauri:dev` → **Data & Print** → **Installed OS / Zebra driver** → **Refresh OS printers** → select that exact queue name → **Print**.
4. Ramko sends **raw** ZPL through `lp -d <queue> -o raw`. If labels come out as garbage PostScript, recreate the queue as a **raw** / Generic queue, or use **Network — printer IP (port 9100)** instead.

Also supported: network **:9100** (no OS driver) and [Zebra Browser Print](https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html) for the web UI.

## Data & Print → Thermal printer

1. Choose **Printer model** (or set language manually).
2. Set **Connection**:
   - **Auto** — OS driver → TCP → USB serial → Browser Print → download
   - **OS / Zebra driver** — installed printer name (desktop)
   - **Network IP** — `192.168.x.x`, port **9100**
3. Click **Print labels**.

### Desktop app (`npm run tauri:dev`)

Required for **network TCP** (without a relay), watch folder, and REST print API. Sends ZPL, TSPL, or raw `.zpl`/`.tspl` watch drops without forcing ZPL validation on TSPL.

### Central relay (`npm run relay`) — network print from any browser

Run one Node process on the LAN and every browser can print to :9100 with **no desktop app and no Browser Print agent**. It also hands out **shared serial numbers** so two operators never print the same barcode.

1. `npm run relay` — prints the URLs it is listening on.
2. In the app: **Data & Print → Central server** → paste the URL → **Test connection**.
3. Tick **Print through the relay** and, if you share sequences, **Shared serial numbers**.

Print falls back to desktop TCP / USB / Browser Print / download if the relay is down. Shared serials deliberately **block the print** instead — see **[server/README.md](./server/README.md)**.

### Browser (`npm run dev`)

- **Network :9100** — Vite mounts `POST /__ramko/print`, a loopback-only Node bridge that forwards ZPL/TSPL to a private LAN printer. The main **Print labels** button uses it when you are not in the desktop app. Standalone: `npm run print-bridge`.
- **Central relay** — network :9100 printing with no local agent (above).- **USB serial** — Chrome/Edge **Web Serial**; pick the printer when prompted; try baud **9600** or **115200**.
- **Zebra Browser Print** — install [Zebra Browser Print](https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html); keep agent running.
- **Fallback** — downloads `.zpl`/`.tspl` you can send with vendor tools, or `scripts/test-print.ps1`.

### PDF (any connected printer)

**Export files → PDF batch** produces one page per label at exact size. Print from the OS to **any** driver (Brother, Rollo, office printers, “Print to PDF”, etc.).

## Troubleshooting

| Issue | Fix |
|-------|-----|
| TCP connection refused | Printer IP wrong, Wi‑Fi guest isolation, or not port 9100 |
| Browser can't reach the relay | Wrong URL/port, relay not running, or firewall on the relay host |
| "Nothing printed — central serial numbers unavailable" | Relay is down; restart it, or untick **Shared serial numbers** to use local counters |
| Garbage on label | Wrong language (ZPL vs TSPL) |
| TSPL failed over TCP (old build) | Update app — TSPL no longer validated as ZPL |
| Browser can’t TCP | Use `tauri:dev` or USB serial |
| OS / Zebra driver selected but Print blocked / empty list | You are in a **browser** — run `npm run tauri:dev`. On Mac, confirm `lpstat -e` shows the queue, then **Refresh OS printers** |
| “Printer not found in OS queue list” | Name mismatch — Refresh and pick the CUPS/Windows name (underscores vs spaces) |
| USB serial empty | Wrong baud; try 9600, 115200; some printers need vendor driver + share |
| Barcodes wrong size | Match **DPI** in Inspector to printer (203 vs 300) |

## DPI

Set label **DPI** in the right panel to match the printer (203 common on Zebra 4″, 300 for small text). Pre-flight warnings flag quiet-zone issues before print.
