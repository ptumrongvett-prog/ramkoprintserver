# Importing BarTender templates into Ramko Track

BarTender saves designs as **proprietary `.btw` binaries**. Ramko Track cannot run BarTender, but you can bring labels in through several paths—**best fidelity first**.

## Supported file types (Import button)

| Format | Source | Fidelity |
|--------|--------|----------|
| **`.ramko.json`** | Save from Ramko Track | Full |
| **BTXML `.xml`** | BarTender Automation / GetFormatProperties or print response | Good (size + fields + print objects) |
| **`.zpl`** | BarTender → print to file / export printer code | Good layout for Zebra-style labels |
| **`.btw`** | Direct upload | **Best-effort** (fields + size from path/binary; layout auto-stacked) |
| **`.zip`** | Folder of the above (e.g. a BarTender label pack) | Same as contained files; multi-label zips open a picker |

### Save a whole pack as Ramko templates

Multi-label zips (e.g. `Bartender1.zip`) open a picker. Use **Save all N as Ramko templates** to persist every label into the template library (idempotent — re-import upserts by archive path). Same action lives under **Govern → Saved labels → Import BarTender zip → Ramko templates**.

Templates then appear in:

- **Build → Templates → My Ramko templates / Imported packs**
- **Govern → Saved labels**

They stay in the browser via `localStorage`. With `npm run relay` + Central server configured, each save is mirrored to `/templates` so other stations can **Pull shared labels**.

After import, use **Label size**, **Swap W↔H**, and the canvas to adjust. Re-save as **`.ramko.json`** for full Ramko features going forward.

---

## Recommended: BTXML XML (Automation or Professional+)

This is the most reliable way to migrate **named data**, **label size**, and **object list** without re-drawing.

### Option A — GetFormatProperties (metadata + named sources)

1. On a PC with BarTender Automation/Enterprise, create a script file `export-props.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<XMLScript Version="2.0">
  <Command Name="Job1">
    <GetFormatProperties>
      <Format>C:\Labels\YourLabel.btw</Format>
    </GetFormatProperties>
  </Command>
</XMLScript>
```

2. Run it with BarTender’s **XML script runner** (or Integration Builder).
3. Save the **XML response** (not the script) as e.g. `YourLabel-btxml.xml`.
4. In Ramko Track → **Import** → select that `.xml` file.

### Option B — Print with ReturnLabelData (objects + values)

Use a `<Print>` command with `ReturnLabelData="true"` (default in many versions). Save the **response XML** after printing to PDF/printer. Ramko parses `<Object Type="Text|Barcode|…">` and `<SubString>` nodes.

---

## ZPL export (common for Zebra shops)

1. In BarTender, configure the label for a **Zebra** printer (or “Generic ZPL”).
2. **Print to file** or use *Export printer code* / *Save as* ZPL if your edition supports it.
3. Import the **`.zpl`** file in Ramko Track.

Ramko reads `^PW` / `^LL` (size), `^FO` positions, `^FD` data, and common barcode commands (`^BC`, `^BQ`, `^BX`, etc.).

---

## Direct `.btw` upload (quick & dirty)

1. **Import** → choose your `.btw`, or a **`.zip`** of labels (picker if the zip has more than one).
2. Ramko scans the file (Seagull string container + ASCII) for:
   - Label dimensions — **folder/file names like `1x0.5` or `4x2` are preferred**, then bounded binary guesses (rejects nonsense sizes)
   - Named strings / field-like text
   - Barcode symbology hints
   - Embedded **preview PNG** (when present) as a guide image on the canvas
3. Objects are **auto-layout** on the label and clamped to fit.
4. For packs: **Save all as Ramko templates** so they remain in the gallery (not a one-off open).

**Limits:** Fonts, exact positions, native BarTender images/RFID/layers, and Intelligent Templates are not fully decoded. Preview PNGs are a visual aid, not editable objects from the original design. For production migration, pair `.btw` with **BTXML XML** or **ZPL** above.

Open-source tools like [Barmaid](https://github.com/EliasOenal/barmaid) manipulate `.btw` on the command line; Ramko uses similar string-extraction ideas in the browser.

---

## What we map today

- **Text** → Ramko text objects (`{{field}}` when names look like data sources)
- **Barcodes** → bwip symbologies (Code 128, QR, Data Matrix, EAN/UPC, PDF417, …)
- **Boxes/lines** → rect/line (ZPL `^GB` or manual fix-up)
- **Page size** → mm + nearest stock preset
- **Sample data** → keys from `{{named}}` placeholders

Not imported yet: database connections, print-time forms, serialization rules, RFID, exact BarTender fonts, substrings/date formats, multi-template documents.

---

## Troubleshooting

| Problem | Action |
|---------|--------|
| Empty label after `.btw` | Re-export **BTXML XML** or **ZPL** from BarTender |
| Wrong size | Prefer folders named `WxH` inches (e.g. `4x2/`); else set **Label size** in the Inspector; **Swap W↔H** if needed |
| Wrong barcode type | Select object → **Change barcode type…** |
| Missing fields | Run **GetFormatProperties** and import the response XML |

---

## Honest expectation

**“Any and all” BarTender templates** in the wild include features only BarTender can interpret. Ramko’s goal is **practical migration**: open the label, preserve data fields and rough layout, print via **ZPL/TSPL/PDF**, and iterate in Ramko without printer-based licensing.

For 100% pixel-perfect clones, keep BarTender as the authoring tool until export paths above are in your workflow—or rebuild the label once in Ramko (often faster than fighting binary `.btw`).
