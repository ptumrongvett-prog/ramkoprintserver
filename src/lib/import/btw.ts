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

/** Typical thermal / sheet label bounds (mm). Rejects binary regex false positives like 92×6″. */
const MIN_LABEL_MM = 6 // ~0.25″
const MAX_LABEL_MM = 360 // ~14″

function isPlausibleLabelMm(w: number, h: number): boolean {
  return (
    Number.isFinite(w) &&
    Number.isFinite(h) &&
    w >= MIN_LABEL_MM &&
    h >= MIN_LABEL_MM &&
    w <= MAX_LABEL_MM &&
    h <= MAX_LABEL_MM
  )
}

function inchesToMm(wIn: number, hIn: number): { w: number; h: number } | null {
  const w = wIn * 25.4
  const h = hIn * 25.4
  return isPlausibleLabelMm(w, h) ? { w, h } : null
}

/**
 * Prefer folder/file name size hints used in shop label packs
 * (e.g. `Bartender1/1x0.5/INPUTWORDS_1x0.5.btw` → 1×0.5″).
 */
export function guessSizeFromPath(path: string): { w: number; h: number } | null {
  const normalized = path.replace(/\\/g, '/')
  // Collect WxH candidates from path segments and basename (inches).
  // Require a clear token boundary so "1938034-00-A" etc. do not match.
  const re =
    /(?:^|[/_\s-])(\d{1,2}(?:\.\d+)?)\s*[x×]\s*(\d{1,2}(?:\.\d+)?)(?=$|[/_\s.-])/gi
  const lastSlash = normalized.lastIndexOf('/')
  let best: { w: number; h: number; score: number } | null = null
  let m: RegExpExecArray | null
  while ((m = re.exec(normalized)) !== null) {
    const wIn = parseFloat(m[1]!)
    const hIn = parseFloat(m[2]!)
    const size = inchesToMm(wIn, hIn)
    if (!size) continue
    // Prefer directory-name hints (…/1x0.5/file.btw) over basename-only.
    const inDir = lastSlash >= 0 && m.index < lastSlash
    const score = (inDir ? 10 : 5) + wIn * hIn
    if (!best || score > best.score) {
      best = { ...size, score }
    }
  }
  return best ? { w: best.w, h: best.h } : null
}

function guessSizeFromText(blob: string): { w: number; h: number } | null {
  const mmPair =
    /(\d{1,3}(?:\.\d+)?)\s*(?:mm|MM)[^\d]{0,24}(\d{1,3}(?:\.\d+)?)\s*(?:mm|MM)/.exec(
      blob,
    )
  if (mmPair) {
    const w = parseFloat(mmPair[1]!)
    const h = parseFloat(mmPair[2]!)
    if (isPlausibleLabelMm(w, h)) return { w, h }
  }

  // Bound each inch component (0.25–14) so binary noise like "92x6 in" is ignored.
  const inch =
    /\b(\d{1,2}(?:\.\d+)?)\s*[x×]\s*(\d{1,2}(?:\.\d+)?)\s*(?:in(?:ch(?:es)?)?|")\b/i.exec(
      blob,
    )
  if (inch) {
    const size = inchesToMm(parseFloat(inch[1]!), parseFloat(inch[2]!))
    if (size) return size
  }

  const mils =
    /LabelWidth[^0-9]{0,20}(\d{3,5})[^0-9]{0,40}LabelHeight[^0-9]{0,20}(\d{3,5})/i.exec(
      blob,
    )
  if (mils) {
    const w = (parseInt(mils[1]!, 10) / 1000) * 25.4
    const h = (parseInt(mils[2]!, 10) / 1000) * 25.4
    if (isPlausibleLabelMm(w, h)) return { w, h }
  }
  return null
}

/** Largest embedded PNG in a .btw (BarTender often stores a square preview). */
export function extractLargestPng(data: Uint8Array): Uint8Array | null {
  let best: Uint8Array | null = null
  let i = 0
  while (i < data.length - 8) {
    if (
      data[i] !== 0x89 ||
      data[i + 1] !== 0x50 ||
      data[i + 2] !== 0x4e ||
      data[i + 3] !== 0x47 ||
      data[i + 4] !== 0x0d ||
      data[i + 5] !== 0x0a ||
      data[i + 6] !== 0x1a ||
      data[i + 7] !== 0x0a
    ) {
      i++
      continue
    }
    let end = -1
    for (let j = i + 8; j < data.length - 7; j++) {
      if (
        data[j] === 0x49 &&
        data[j + 1] === 0x45 &&
        data[j + 2] === 0x4e &&
        data[j + 3] === 0x44
      ) {
        end = j + 8 // IEND + CRC
        break
      }
    }
    if (end > i) {
      const chunk = data.subarray(i, end)
      if (!best || chunk.length > best.length) best = chunk
      i = end
    } else {
      i++
    }
  }
  return best
}

function pngToDataUrl(png: Uint8Array): string {
  const chunk = 0x8000
  let binary = ''
  for (let i = 0; i < png.length; i += chunk) {
    binary += String.fromCharCode(...png.subarray(i, i + chunk))
  }
  // btoa is available in browsers and modern Node (via undici/global).
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(png).toString('base64')
  return `data:image/png;base64,${b64}`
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

    if (isLikelyBarcodeObject('', symbologyHints.join(' '), s)) {
      objects.push({
        kind: 'barcode',
        name: s,
        value: toRamkoFieldRef(s, s),
        symbology: mapBarTenderSymbology(symbologyHints.join(' ') || s),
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

export type ImportBtwOptions = {
  /** Full archive path or folder context, used for WxH size hints (e.g. `1x0.5/label.btw`). */
  pathHint?: string
}

export async function importBtwBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  options?: ImportBtwOptions,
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

  const pathForSize = options?.pathHint || fileName
  const fromPath = guessSizeFromPath(pathForSize)
  const fromBinary = guessSizeFromText(ascii + '\n' + utf16.join('\n'))
  const size = fromPath ?? fromBinary ?? { w: 101.6, h: 50.8 }
  if (fromPath) {
    const wIn = +(fromPath.w / 25.4).toFixed(3)
    const hIn = +(fromPath.h / 25.4).toFixed(3)
    warnings.push(
      `Label size from file/folder name: ${wIn}×${hIn}″. Confirm in Inspector if needed.`,
    )
  } else if (!fromBinary) {
    warnings.push(
      'Label size not found in .btw or path — defaulting to 4×2″. Set size in Inspector.',
    )
  }

  let objects = stringsToObjects(strings)
  // Prefer barcodes when we see GS1 / RFID / EPC hints
  if (/RFID|EPC|SGTIN/i.test(ascii)) {
    warnings.push('RFID/EPC strings detected — add an RFID object in Ramko if needed.')
  }

  const png = extractLargestPng(data)
  const previewUrl = png && png.length > 64 && png.length < 120_000
    ? pngToDataUrl(png)
    : null
  if (previewUrl) {
    objects = [
      {
        kind: 'image',
        name: 'BarTender preview',
        value: previewUrl,
      },
      ...objects,
    ]
    warnings.push(
      'Embedded BarTender preview PNG attached as an image — use as a visual guide while rebuilding fields.',
    )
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
    const fieldCount = objects.filter((o) => o.kind !== 'image').length
    if (fieldCount > 0) {
      warnings.push(
        `Extracted ~${fieldCount} object(s) from .btw strings. Verify positions and symbologies on the canvas.`,
      )
    }
  }

  const sampleData: Record<string, string> = {}
  for (const o of objects) {
    if (o.kind === 'image') continue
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
