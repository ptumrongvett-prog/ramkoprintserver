import type { LabelDocument } from '../../types/label'
import { matchStockId } from '../zebraStocks'
import { fitDocumentLayout } from '../reflowLabel'
import {
  isLikelyBarcodeObject,
  mapBarTenderSymbology,
  slugImportName,
  toRamkoFieldRef,
} from './bartenderMap'
import { layoutImportedObjects, type ImportedObject } from './layoutImported'
import type { BtxmlImportResult } from './btxml'

const BTW_MARKERS = ['Bar Tender Format File', 'Seagull Scientific']

/** Extract UTF-16 strings using Barmaid-style length prefixes (best-effort). */
function extractUtf16Strings(data: Uint8Array): string[] {
  const out: string[] = []
  let i = 0
  while (i < data.length - 6) {
    if (data[i] === 0xff && data[i + 1] === 0xfe && data[i + 2] === 0xff) {
      if (data[i + 3] === 0xff && i + 6 < data.length) {
        const len = data[i + 4]! | (data[i + 5]! << 8)
        const start = i + 6
        if (len > 0 && len < 2000 && start + len * 2 <= data.length) {
          out.push(decodeUtf16Le(data, start, len))
          i = start + len * 2
          continue
        }
      } else {
        const len = data[i + 3]!
        const start = i + 4
        if (len > 0 && len < 255 && start + len * 2 <= data.length) {
          out.push(decodeUtf16Le(data, start, len))
          i = start + len * 2
          continue
        }
      }
    }
    i++
  }
  return out
}

function decodeUtf16Le(data: Uint8Array, start: number, charCount: number): string {
  let s = ''
  for (let c = 0; c < charCount; c++) {
    const lo = data[start + c * 2]!
    const hi = data[start + c * 2 + 1]!
    if (hi !== 0) break
    s += String.fromCharCode(lo)
  }
  return s.trim()
}

function asciiScan(data: Uint8Array): string {
  let s = ''
  for (let i = 0; i < data.length; i++) {
    const c = data[i]!
    s += c >= 32 && c < 127 ? String.fromCharCode(c) : ' '
  }
  return s
}

function guessSizeFromText(blob: string): { w: number; h: number } | null {
  const mmPair =
    /(\d{2,3}(?:\.\d+)?)\s*(?:mm|MM)[^\d]{0,40}(\d{2,3}(?:\.\d+)?)\s*(?:mm|MM)/.exec(
      blob,
    )
  if (mmPair) {
    return { w: parseFloat(mmPair[1]!), h: parseFloat(mmPair[2]!) }
  }
  const inch =
    /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:in|inch|")/i.exec(blob)
  if (inch) {
    return { w: parseFloat(inch[1]!) * 25.4, h: parseFloat(inch[2]!) * 25.4 }
  }
  const mils =
    /LabelWidth[^0-9]{0,20}(\d{3,5})[^0-9]{0,40}LabelHeight[^0-9]{0,20}(\d{3,5})/i.exec(
      blob,
    )
  if (mils) {
    return {
      w: (parseInt(mils[1]!, 10) / 1000) * 25.4,
      h: (parseInt(mils[2]!, 10) / 1000) * 25.4,
    }
  }
  return null
}

function uniqueStrings(strings: string[], minLen = 2): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of strings) {
    const s = raw.replace(/\0/g, '').trim()
    if (s.length < minLen || seen.has(s)) continue
    if (/^[\x00-\x1f]+$/.test(s)) continue
    seen.add(s)
    out.push(s)
  }
  return out
}

function stringsToObjects(strings: string[]): ImportedObject[] {
  const objects: ImportedObject[] = []
  const symbologyHints = strings.filter((s) =>
    /code|qr|matrix|pdf417|upc|ean|datamatrix/i.test(s),
  )

  for (const s of strings) {
    if (BTW_MARKERS.some((m) => s.includes(m))) continue
    if (/^Windows|^Automation|^UltraLite|^Edition/i.test(s)) continue
    if (/^Text \d+$|^Barcode \d+$|^Picture \d+$/.test(s)) continue
    if (s.length > 120) continue

    // Judge each string on its own text. Feeding in symbologies found
    // elsewhere in the file turned every string into a barcode.
    if (isLikelyBarcodeObject('', '', s)) {
      objects.push({
        kind: 'barcode',
        name: s,
        value: toRamkoFieldRef(s, s),
        symbology: mapBarTenderSymbology(s),
      })
      continue
    }

    if (/^Barcode \d+/i.test(s) || /^Bar Code/i.test(s)) {
      objects.push({
        kind: 'barcode',
        name: s,
        value: toRamkoFieldRef(s, '{{sku}}'),
        symbology: mapBarTenderSymbology(symbologyHints.join(' ')),
      })
      continue
    }

    if (
      /^Text \d+/i.test(s) ||
      s.includes('{{') ||
      /^[A-Za-z][A-Za-z0-9_ ]{1,40}$/.test(s)
    ) {
      if (/code.?128|qr.?code|seagull|scientific/i.test(s)) continue
      objects.push({
        kind: 'text',
        name: s,
        value: s.includes('{{') ? s : toRamkoFieldRef(s, s),
      })
    }
  }

  const deduped: ImportedObject[] = []
  const keys = new Set<string>()
  for (const o of objects) {
    const k = `${o.kind}:${o.value}`
    if (keys.has(k)) continue
    keys.add(k)
    deduped.push(o)
  }
  return deduped.slice(0, 24)
}

export async function importBtwBuffer(
  buffer: ArrayBuffer,
  fileName: string,
): Promise<BtxmlImportResult> {
  const warnings: string[] = [
    'BarTender .btw is a proprietary binary format. This is a best-effort import — for full fidelity, also export BTXML (GetFormatProperties) or ZPL from BarTender and open that file here.',
  ]

  const data = new Uint8Array(buffer)
  const ascii = asciiScan(data)
  if (!BTW_MARKERS.some((m) => ascii.includes(m)) && data.length > 100) {
    warnings.push(
      'File may not be a BarTender .btw (missing Seagull header). Trying anyway.',
    )
  }

  const utf16 = extractUtf16Strings(data)
  // Also pull printable ASCII runs (OLE compound stores many named streams).
  const asciiRuns = (ascii.match(/[A-Za-z0-9_\-./{{}} ]{3,60}/g) ?? []).filter(
    (s) => !/^(This|That|The|And|For|With)$/i.test(s),
  )
  const strings = uniqueStrings([
    ...utf16,
    ...asciiRuns,
    ...ascii.split(/\s{2,}/).filter((s) => s.length > 2 && s.length < 80),
  ])

  if (data[0] === 0xd0 && data[1] === 0xcf && data[2] === 0x11) {
    warnings.push(
      'Detected OLE compound .btw — extracted named strings; layout geometry is approximate.',
    )
  }

  const size = guessSizeFromText(ascii + '\n' + utf16.join('\n')) ?? {
    w: 101.6,
    h: 50.8,
  }
  if (!guessSizeFromText(ascii + '\n' + utf16.join('\n'))) {
    warnings.push('Label size not found in .btw — defaulting to 4×2″. Set size in Inspector.')
  }

  let objects = stringsToObjects(strings)
  // Prefer barcodes when we see GS1 / RFID / EPC hints
  if (/RFID|EPC|SGTIN/i.test(ascii)) {
    warnings.push('RFID/EPC strings detected — add an RFID object in Ramko if needed.')
  }
  if (objects.length === 0) {
    warnings.push(
      'Could not extract fields from .btw. In BarTender: File → Export → BTXML / ZPL, or run GetFormatProperties and open the XML here.',
    )
    objects = [
      {
        kind: 'text',
        name: 'Import',
        value: 'Re-import using BTXML XML or ZPL — see BARTENDER-IMPORT.md',
      },
    ]
  } else {
    warnings.push(
      `Extracted ~${objects.length} object(s) from .btw strings. Verify positions and symbologies on the canvas.`,
    )
  }

  const sampleData: Record<string, string> = {}
  for (const o of objects) {
    const m = o.value.match(/^\{\{(\w+)\}\}$/)
    if (m) sampleData[m[1]!] = o.name ?? m[1]!
  }

  let doc: LabelDocument = {
    version: 1,
    name: slugImportName(fileName),
    unit: 'mm',
    size,
    stockId: matchStockId(size.w, size.h),
    dpi: 203,
    sampleData,
    elements: layoutImportedObjects(size, objects),
  }
  doc = fitDocumentLayout(doc)
  return { doc, warnings }
}

export function isBtwBuffer(buffer: ArrayBuffer): boolean {
  const ascii = asciiScan(new Uint8Array(buffer.slice(0, Math.min(8192, buffer.byteLength))))
  return BTW_MARKERS.some((m) => ascii.includes(m))
}
