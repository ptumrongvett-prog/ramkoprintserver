# Zebra thermal printer drivers (local cache)

Zebra **does not publish direct, ungated `.exe` / `.dmg` driver URLs**.  
Windows ZDesigner / Nucleus Connector / Browser Print packages require accepting
Zebra’s EULA (and sometimes a short form) on [zebra.com](https://www.zebra.com/drivers).

This folder holds what we *can* fetch without that gate, plus helpers to open
the official download pages for every Zebra model in Ramko’s catalog.

## Get the actual drivers (you must click Accept)

1. **All-in-one Windows (recommended):** https://www.zebra.com/setup  
   → **Zebra Nucleus Connector** (includes Windows printer drivers / former ZSU)
2. **By model:** https://www.zebra.com/drivers → search model → **Downloads → Driver**
3. **Browser Print** (web printing agent):  
   https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html  
   (request / form gated)

Or from this repo:

```bash
./scripts/open-zebra-driver-pages.sh
```

Save the `.exe` installers into `vendor/zebra-drivers/windows/` (gitignored).

## Already downloaded here (public docs)

| File | Notes |
|------|--------|
| `docs/printer-setup-utilities-windows-fact-sheet-en-us.pdf` | Setup Utilities overview |
| `docs/zd421-zd621-ug-en.pdf` | ZD421 / ZD621 user guide |
| `docs/zt411-zt421-ug-en.pdf` | ZT411 / ZT421 user guide |
| `docs/gk420d-ug-en.pdf` | GK420d user guide |

## macOS note

Zebra does not ship a full ZDesigner stack like Windows. Use CUPS **Zebra ZPL**
queues, **network :9100**, or **Browser Print**. Ramko’s **OS / Zebra driver**
path prints raw ZPL through whichever queue you install.
