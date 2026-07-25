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

/**
 * A .btw is a plaintext header followed by zlib members holding the real
 * document. Without inflating them an import only sees the file's description
 * blurb, which is why scraped labels used to come out as noise.
 */
async function inflateMember(
  data: Uint8Array,
  offset: number,
): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null

  let stream: DecompressionStream
  try {
    stream = new DecompressionStream('deflate')
  } catch {
    return null
  }

  const chunks: Uint8Array[] = []
  const reader = stream.readable.getReader()
  const collect = (async () => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) chunks.push(value)
    }
  })()

  // Copy into a plain ArrayBuffer-backed view; a subarray keeps the source's
  // ArrayBufferLike type, which is not a BufferSource.
  const member = new Uint8Array(data.subarray(offset))
  const writer = stream.writable.getWriter()
  void writer.write(member).catch(() => {})
  void writer.close().catch(() => {})

  // The member is followed by more container bytes, so the tail always
  // errors — whatever decoded before that is still the document.
  try {
    await collect
  } catch {
    /* expected: trailing container data after the member */
  }

  if (!chunks.length) return null
  let total = 0
  for (const c of chunks) total += c.length
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

async function inflateAllMembers(data: Uint8Array): Promise<Uint8Array[]> {
  const out: Uint8Array[] = []
  for (let i = 0; i < data.length - 2; i++) {
    if (data[i] !== 0x78) continue
    const flag = data[i + 1]!
    if (flag !== 0x01 && flag !== 0x9c && flag !== 0xda && flag !== 0x5e) continue
    const inflated = await inflateMember(data, i)
    if (inflated && inflated.length > 64) out.push(inflated)
  }
  return out
}

/** BarTender length-prefixed UTF-16: FF FE FF <u8 len>, or FF FE FF FF <u16 len>. */
function extractPrefixedUtf16(d: Uint8Array): string[] {
  const out: string[] = []
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength)
  let i = 0
  while (i < d.length - 6) {
    if (d[i] === 0xff && d[i + 1] === 0xfe && d[i + 2] === 0xff) {
      const wide = d[i + 3] === 0xff
      const len = wide ? view.getUint16(i + 4, true) : d[i + 3]!
      const start = wide ? i + 6 : i + 4
      if (len > 0 && len < 4000 && start + len * 2 <= d.length) {
        let s = ''
        let ok = true
        for (let c = 0; c < len; c++) {
          const code = view.getUint16(start + c * 2, true)
          if (code === 0 || code > 0xfffd) {
            ok = false
            break
          }
          s += String.fromCharCode(code)
        }
        if (ok && s.trim()) out.push(s.trim())
        i = start + len * 2
        continue
      }
    }
    i++
  }
  return out
}

/**
 * Scaffolding strings, measured by decompressing the 188 stock BarTender 2022
 * templates and keeping what appeared in a quarter or more of them. Content
 * words that happen to be common ("City", "Serial Number") are deliberately
 * absent — they are real label fields.
 */
const BTW_SCAFFOLD_LITERALS = new Set([
  'BarTender', 'idbtlf', 'PredefinedStocksPage', 'BackgroundPicturePage',
  'PromptOptionsPage', 'Picture', 'Picture.bmp', 'bmp', 'Use Printer Settings',
  'Sample Text', 'Sample Prompt', 'Enter Data', 'Box Options', 'Print Options',
  'DataSource', 'Data Source', 'Data Entry Form', 'Screen Data',
  'Dialog Control', 'TextTransforms', 'Functions and Subs',
  'Procedures for All Events', 'BatchCount', 'FormatID', 'Format1',
  'PrinterCopies', 'SerializedCount', 'Print Quantity', 'Copies', 'Copies:',
  'Serial Numbers:', 'Identical Copies of Label:', 'Serialized Copies',
  'Background Color', 'None', 'US', 'en-US', '1033', '1...', '0', '9',
  'Native PDF Export', 'Microsoft Print To PDF',
  'Microsoft XPS Document Writer v4',
  // Localised equivalents of "Enter Data" / "Sample Text" / "Sample Dialog".
  'Digitar dados', 'Texto exemplo', 'Introducir datos', 'Texto de ejemplo',
  'Saisir les données', 'Exemple de texte', 'Daten eingeben', 'Beispieltext',
  'Eksempeldialog', 'Inserire dati', 'Testo di esempio',
])

/** Default object names BarTender assigns, in any language: "Box 1", "Caixa 1". */
const BTW_DEFAULT_OBJECT =
  /^(?:text|box|line|picture|barcode|layer|template|form|background(?: color| picture| magnetic stripe)?|rfid antenna|group box|text input box|copies|serial numbers|identical copies|serialized labels|caixa|texto|linha|imagem|cuadro|texte|boîte|feld|kästchen)\s+\d+$/i

const BTW_BOILERPLATE = [
  /^BarTender$/i,
  /^idbtlf/i,
  /^Root\./,
  /^(OnProcessData|OnPostSerialize|Functions and Subs|Procedures for All Events)$/i,
  /^(Enter Data|Sample Prompt|Sample Text|Sample Dialog|Eksempeldialog)$/i,
  /^(Use Printer Settings|Screen Data|DataSource|Data Source|Text Control|None)$/i,
  /^(Input Data File|Identical Copies of Label:?|Serialized Labels:?)$/i,
  / (Options|Page)$/i,
  /Page$/,
  // Default object names such as "Text 1", "Box 1", "RFID Antenna 1".
  /^(Text|Box|Line|Picture|Ellipse|Rectangle|Barcode|Symbol|Layer|Template|Shape|Table)\s+\d+$/i,
  /^(Background Picture|Background Magnetic Stripe|Magnetic Stripe|RFID Antenna|Text Input Box|Group Box)\s*\d*$/i,
  /^(Picture|Print Quantity|Object|Layer)$/i,
  // Ports, and RFID / magnetic-stripe objects in any language.
  /^(COM|LPT|USB|NUL|FILE)\d*:?$/i,
  /rfid.*\d$/i,
  /magn[eé]t\w*.*\d$/i,
  /^[0-9]+$/,
  /^[0-9A-Z]{10,}$/,
  /^[\s_()?*[\]{}#;.,|/\\●•-]+$/,
  /^\(\?{3}\)|^\(9{3}\)|^\(_{3}\)/,
  /^\[[0-9A-Za-z-]+\]\*?$/,
  /^</,
  /\(\d+\s*dpi\)/i,
  /(printer driver|xps document writer|universal printing|pcl ?6)/i,
  /^(Zebra|SATO|Datamax|Honeywell|Intermec|TSC|Godex|Brother|Dymo|Epson)$/i,
  /^(bmp|png|jpg|jpeg|emf|wmf)$/i,
]

function isBoilerplate(s: string): boolean {
  if (BTW_SCAFFOLD_LITERALS.has(s)) return true
  if (BTW_DEFAULT_OBJECT.test(s)) return true
  return BTW_BOILERPLATE.some((re) => re.test(s))
}

/**
 * BarTender data sources are identifiers; captions and sample values are
 * prose. Only the former should become a Ramko `{{field}}` — otherwise a
 * company name prints as "{{JAMES_E_WAGNER_CULTIVATION_LTD}}".
 */
function looksLikeFieldName(s: string): boolean {
  if (s.includes(' ') || s.length > 40) return false
  return (
    /^[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+$/.test(s) ||
    /^[a-z]+(?:[A-Z][a-z0-9]*)+$/.test(s) ||
    /^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+$/.test(s)
  )
}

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

/** Typical thermal / sheet label bounds (mm). Rejects binary regex false positives. */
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
    const inDir = lastSlash >= 0 && m.index < lastSlash
    const score = (inDir ? 10 : 5) + wIn * hIn
    if (!best || score > best.score) {
      best = { ...size, score }
    }
  }
  return best ? { w: best.w, h: best.h } : null
}

/**
 * BarTender stores designed size in plaintext `<Metadata>`:
 * `<TemplateSize>1" x 0.5"</TemplateSize>` (also `0.98" x 0.5"`, `4" x 6"`).
 */
export function parseTemplateSize(blob: string): { w: number; h: number } | null {
  const tag =
    /<TemplateSize>\s*([^<]+?)\s*<\/TemplateSize>/i.exec(blob)?.[1]?.trim()
  if (!tag) return null
  const pair =
    /(\d+(?:\.\d+)?)\s*"?\s*[x×]\s*(\d+(?:\.\d+)?)\s*"?/i.exec(tag)
  if (!pair) return null
  return inchesToMm(parseFloat(pair[1]!), parseFloat(pair[2]!))
}

function guessSizeFromText(blob: string): { w: number; h: number } | null {
  const fromTemplate = parseTemplateSize(blob)
  if (fromTemplate) return fromTemplate

  const mmPair =
    /(\d{1,3}(?:\.\d+)?)\s*(?:mm|MM)[^\d]{0,24}(\d{1,3}(?:\.\d+)?)\s*(?:mm|MM)/.exec(
      blob,
    )
  if (mmPair) {
    const w = parseFloat(mmPair[1]!)
    const h = parseFloat(mmPair[2]!)
    if (isPlausibleLabelMm(w, h)) return { w, h }
  }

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

export type ResolvedLabelSize = {
  w: number
  h: number
  source: 'template-size' | 'path' | 'binary' | 'default'
}

/**
 * Size resolution for .btw / zip packs.
 * Prefer embedded TemplateSize (true design), then folder/filename WxH, then
 * other binary hints — never keep the 4×2 default when the path says otherwise.
 */
export function resolveBtwLabelSize(
  pathHint: string,
  textBlobs: string[],
): ResolvedLabelSize {
  const joined = textBlobs.filter(Boolean).join('\n')
  const fromTemplate = parseTemplateSize(joined)
  if (fromTemplate) return { ...fromTemplate, source: 'template-size' }

  const fromPath = guessSizeFromPath(pathHint)
  if (fromPath) return { ...fromPath, source: 'path' }

  const fromBinary = guessSizeFromText(joined)
  if (fromBinary) return { ...fromBinary, source: 'binary' }

  return { w: 101.6, h: 50.8, source: 'default' }
}

/**
 * Fast size peek for zip pickers / size chips — no zlib inflate.
 * `<TemplateSize>` lives in the plaintext .btw header for BarTender packs;
 * falls back to folder/filename WxH, then other binary scrapes.
 */
export function peekBtwLabelSize(
  data: Uint8Array,
  pathHint: string,
): ResolvedLabelSize {
  const ascii = asciiScan(data)
  const utf16 = extractUtf16Strings(data).join('\n')
  return resolveBtwLabelSize(pathHint, [ascii, utf16])
}

/** Format mm size as inches for UI (e.g. `1×0.5″`). */
export function formatSizeInches(wMm: number, hMm: number): string {
  const neat = (n: number) => {
    const r = Math.round(n * 1000) / 1000
    if (Number.isInteger(r)) return String(r)
    return String(r)
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '')
  }
  return `${neat(wMm / 25.4)}×${neat(hMm / 25.4)}″`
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

    // Anything left is label content. Requiring plain alphanumerics here used
    // to drop real captions like "PART # / CUST (P)".
    if (/code.?128|qr.?code|seagull|scientific/i.test(s)) continue
    objects.push({
      kind: 'text',
      name: s,
      value: s.includes('{{')
        ? s
        : looksLikeFieldName(s)
          ? toRamkoFieldRef(s, s)
          : s,
    })
  }

  const deduped: ImportedObject[] = []
  const keys = new Set<string>()
  const keptNames: string[] = []
  for (const o of objects) {
    const k = `${o.kind}:${o.value}`
    if (keys.has(k)) continue

    // .btw stores a field's name, its operator prompt and a sample value as
    // separate strings, so "SendTo_City" also yields "Ship To City" and
    // "City". Keep the most specific and drop the echoes.
    const norm = (o.name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
    if (norm.length >= 3 && keptNames.some((prev) => prev.includes(norm))) continue

    keys.add(k)
    if (norm) keptNames.push(norm)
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

  // The document lives in zlib members; the outer bytes are only the header.
  const inflated = await inflateAllMembers(data)
  const inner: string[] = []
  for (const blob of inflated) {
    for (const raw of extractPrefixedUtf16(blob)) {
      // BarTender stores multi-line captions with embedded CRs.
      const s = raw.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
      if (s && !isBoilerplate(s) && s.length < 120) inner.push(s)
    }
  }

  let strings: string[]
  if (inner.length) {
    strings = uniqueStrings(inner)
    warnings.push(
      `Decompressed ${inflated.length} embedded stream(s) and recovered ${strings.length} object string(s).`,
    )
  } else {
    // Fall back to scraping the container when nothing decompresses.
    const asciiRuns = (ascii.match(/[A-Za-z0-9_\-./{{}} ]{3,60}/g) ?? []).filter(
      (s) => !/^(This|That|The|And|For|With)$/i.test(s),
    )
    strings = uniqueStrings([
      ...utf16,
      ...asciiRuns,
      ...ascii.split(/\s{2,}/).filter((s) => s.length > 2 && s.length < 80),
    ])
    warnings.push(
      'Could not decompress the embedded streams — falling back to raw text scraping, which is much less accurate.',
    )
  }

  // The plaintext header records which printer the format was designed against.
  const designedFor = /Printer:\s*Name=([^;\r\n]+)/.exec(ascii)?.[1]?.trim()
  if (designedFor) {
    warnings.push(`Designed in BarTender for "${designedFor}" — check DPI and label size.`)
  }
  warnings.push(
    'Object positions, fonts and sizes are not stored as readable values in .btw, so everything is stacked top-to-bottom. Export BTXML or ZPL from BarTender for true layout.',
  )

  const pathForSize = options?.pathHint || fileName
  // Inflated members can also carry Metadata / TemplateSize in rare packs.
  const inflatedAscii = inflated.map((b) => asciiScan(b)).join('\n')
  const resolved = resolveBtwLabelSize(pathForSize, [
    ascii,
    utf16.join('\n'),
    inflatedAscii,
  ])
  const size = { w: resolved.w, h: resolved.h }
  if (resolved.source === 'template-size') {
    warnings.push(
      `Label size from embedded <TemplateSize>: ${formatSizeInches(size.w, size.h)}.`,
    )
  } else if (resolved.source === 'path') {
    warnings.push(
      `Label size from file/folder name: ${formatSizeInches(size.w, size.h)}. Confirm in Inspector if needed.`,
    )
  } else if (resolved.source === 'binary') {
    warnings.push(
      `Label size guessed from .btw binary: ${formatSizeInches(size.w, size.h)}. Confirm in Inspector.`,
    )
  } else {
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
  const previewUrl =
    png && png.length > 64 && png.length < 120_000 ? pngToDataUrl(png) : null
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
