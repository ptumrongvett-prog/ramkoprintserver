import type { BarcodeSymbology } from '../types/label'

/**
 * Image → value scanner.
 *
 * Two-stage pipeline so a photo of a barcode always yields *something*:
 *   1. Try to actually decode the symbol with ZXing (Code128, QR, EAN, …).
 *   2. If decoding fails, run OCR (tesseract.js) on the human-readable digits
 *      printed under/near the barcode and return the most barcode-like token.
 *
 * Both libraries are heavy, so they are loaded lazily via dynamic import the
 * first time a scan actually runs — nothing is added to the initial bundle.
 */

export type ScanSource = 'barcode' | 'ocr'

export type ScanResult = {
  /** Best value we could read. Empty string means nothing usable was found. */
  text: string
  /** How we got it: a real decode vs. OCR of the printed digits. */
  source: ScanSource
  /** Guessed symbology when we truly decoded the barcode. */
  symbology?: BarcodeSymbology
  /** OCR confidence 0–100 when OCR ran. */
  confidence?: number
  /** Other tokens OCR found, so the UI can offer alternatives. */
  candidates?: string[]
  /**
   * Extra human-readable text from OCR (e.g. product name under a barcode)
   * when it differs from the decoded value.
   */
  ocrText?: string
}

/** One canvas asset the scanner thinks should be created. */
export type DetectedAsset =
  | {
      kind: 'barcode'
      value: string
      symbology: BarcodeSymbology
      reason: string
    }
  | {
      kind: 'text'
      value: string
      reason: string
    }

export type ScanInput =
  | File
  | Blob
  | HTMLImageElement
  | HTMLCanvasElement
  | HTMLVideoElement
  | string // data URL or object URL

/** Map a ZXing BarcodeFormat enum value to our designer symbology. */
function zxingFormatToSymbology(format: number): BarcodeSymbology | undefined {
  // Values mirror @zxing/library BarcodeFormat enum (stable ordinals).
  switch (format) {
    case 1: // AZTEC
      return 'azteccode'
    case 3: // CODABAR
      return 'codabar'
    case 4: // CODE_39
      return 'code39'
    case 5: // CODE_93
      return 'code93'
    case 6: // CODE_128
      return 'code128'
    case 7: // DATA_MATRIX
      return 'datamatrix'
    case 8: // EAN_8
      return 'ean8'
    case 9: // EAN_13
      return 'ean13'
    case 10: // ITF
      return 'interleaved2of5'
    case 11: // MAXICODE
      return 'maxicode'
    case 12: // PDF_417
      return 'pdf417'
    case 13: // QR_CODE
      return 'qrcode'
    case 14: // RSS_14
      return 'databaromni'
    case 15: // RSS_EXPANDED
      return 'databarexpanded'
    case 16: // UPC_A
      return 'upca'
    case 17: // UPC_E
      return 'upce'
    default:
      return undefined
  }
}

/** Turn any accepted input into a data/object URL a decoder can load. */
async function toImageUrl(input: ScanInput): Promise<{
  url: string
  revoke: boolean
}> {
  if (typeof input === 'string') return { url: input, revoke: false }
  if (input instanceof HTMLImageElement) return { url: input.src, revoke: false }
  if (
    input instanceof HTMLCanvasElement ||
    input instanceof HTMLVideoElement
  ) {
    const canvas = document.createElement('canvas')
    const w =
      input instanceof HTMLVideoElement ? input.videoWidth : input.width
    const h =
      input instanceof HTMLVideoElement ? input.videoHeight : input.height
    canvas.width = w || 640
    canvas.height = h || 480
    const ctx = canvas.getContext('2d')
    if (ctx) ctx.drawImage(input, 0, 0, canvas.width, canvas.height)
    return { url: canvas.toDataURL('image/png'), revoke: false }
  }
  // File | Blob
  const url = URL.createObjectURL(input)
  return { url, revoke: true }
}

/** Pull the most barcode-looking token out of raw OCR text. */
export function extractBarcodeCandidates(raw: string): string[] {
  const tokens = raw
    .split(/[\s\n\r]+/)
    .map((t) => t.replace(/[^0-9A-Za-z\-]/g, '').trim())
    .filter((t) => t.length >= 4)

  const score = (t: string) => {
    const digits = (t.match(/\d/g) || []).length
    // Prefer long, digit-heavy tokens (typical of barcodes).
    return digits * 2 + t.length + (digits / t.length >= 0.6 ? 5 : 0)
  }

  const seen = new Set<string>()
  return tokens
    .filter((t) => (seen.has(t) ? false : (seen.add(t), true)))
    .sort((a, b) => score(b) - score(a))
}

let cachedReader: unknown = null

async function getZxingReader() {
  if (cachedReader) return cachedReader as { decodeFromImageUrl: (u: string) => Promise<{ getText(): string; getBarcodeFormat(): number }> }
  const zxing = await import('@zxing/library')
  const { BrowserMultiFormatReader, DecodeHintType, BarcodeFormat } = zxing as unknown as {
    BrowserMultiFormatReader: new (hints?: unknown) => unknown
    DecodeHintType: Record<string, number>
    BarcodeFormat: Record<string, number>
  }
  const hints = new Map<number, unknown>()
  hints.set(DecodeHintType.TRY_HARDER as number, true)
  // Let ZXing consider every format we support.
  hints.set(
    DecodeHintType.POSSIBLE_FORMATS as number,
    Object.values(BarcodeFormat).filter((v) => typeof v === 'number'),
  )
  cachedReader = new BrowserMultiFormatReader(hints)
  return cachedReader as { decodeFromImageUrl: (u: string) => Promise<{ getText(): string; getBarcodeFormat(): number }> }
}

/** Try a real barcode decode. Resolves undefined when nothing decodes. */
export async function decodeBarcode(
  input: ScanInput,
): Promise<{ text: string; symbology?: BarcodeSymbology } | undefined> {
  const { url, revoke } = await toImageUrl(input)
  try {
    const reader = await getZxingReader()
    const result = await reader.decodeFromImageUrl(url)
    const text = result.getText()
    if (!text) return undefined
    return { text, symbology: zxingFormatToSymbology(result.getBarcodeFormat()) }
  } catch {
    return undefined
  } finally {
    if (revoke) URL.revokeObjectURL(url)
  }
}

let cachedWorker: unknown = null

async function getOcrWorker() {
  if (cachedWorker) return cachedWorker
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('eng')
  await worker.setParameters({
    // Barcodes print uppercase + digits + a few separators.
    tessedit_char_whitelist:
      '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-.() ',
  })
  cachedWorker = worker
  return worker
}

/** Normalize for comparing barcode payload vs OCR line. */
function normalizeCode(s: string): string {
  return s.replace(/[\s\-_()]/g, '').toUpperCase()
}

/** Prefer a non-barcode OCR line (product name / title) when present. */
export function extractHumanReadable(
  raw: string,
  barcodeValue?: string,
): string | undefined {
  const barcodeNorm = barcodeValue ? normalizeCode(barcodeValue) : ''
  const lines = raw
    .split(/\n/)
    .map((l) => l.replace(/[^0-9A-Za-z\s\-.]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2)

  for (const line of lines) {
    if (barcodeNorm && normalizeCode(line) === barcodeNorm) continue
    if (barcodeNorm && barcodeNorm.includes(normalizeCode(line))) continue
    // Prefer lines that look like words, not just another digit dump.
    if (/[A-Za-z]{2,}/.test(line)) return line
  }
  return undefined
}

/** Digit-heavy / code-like strings should become barcode assets. */
export function looksLikeBarcodeValue(text: string): boolean {
  const t = text.trim()
  if (t.length < 4 || t.length > 80) return false
  if (/^https?:\/\//i.test(t)) return true
  if (/^\(\d{2}\)/.test(t)) return true // GS1 AI
  const digits = (t.match(/\d/g) || []).length
  const ratio = digits / t.length
  if (ratio >= 0.7 && digits >= 6) return true
  if (/^[A-Z0-9][A-Z0-9\-./+$%]{5,}$/i.test(t) && !/\s/.test(t)) return true
  return false
}

/** Best-effort symbology from the string shape when ZXing didn't decode. */
export function guessSymbologyFromText(text: string): BarcodeSymbology {
  const t = text.trim()
  if (/^https?:\/\//i.test(t)) return 'qrcode'
  if (/^\(\d{2}\)/.test(t)) return 'gs1-128'
  const digits = t.replace(/\D/g, '')
  if (digits.length === 12 && /^\d+$/.test(digits)) return 'upca'
  if (digits.length === 13 && /^\d+$/.test(digits)) return 'ean13'
  if (digits.length === 14 && /^\d+$/.test(digits)) return 'itf14'
  if (digits.length === 8 && /^\d+$/.test(digits)) return 'ean8'
  return 'code128'
}

/**
 * Decide which canvas assets to create from a scan result.
 * Pass `editedValue` when the user corrected the primary value in the dialog.
 */
export function planAssetsFromScan(
  result: ScanResult,
  editedValue?: string,
): DetectedAsset[] {
  const value = (editedValue ?? result.text).trim()
  if (!value) return []

  const assets: DetectedAsset[] = []

  if (result.source === 'barcode') {
    assets.push({
      kind: 'barcode',
      value,
      symbology: result.symbology ?? guessSymbologyFromText(value),
      reason: `Decoded ${result.symbology ?? 'barcode'}`,
    })
    const ocr = result.ocrText?.trim()
    if (ocr && normalizeCode(ocr) !== normalizeCode(value)) {
      assets.push({
        kind: 'text',
        value: ocr,
        reason: 'Human-readable text near barcode',
      })
    }
    return assets
  }

  // OCR-only: codes → barcode, words → text.
  if (looksLikeBarcodeValue(value)) {
    assets.push({
      kind: 'barcode',
      value,
      symbology: guessSymbologyFromText(value),
      reason: 'OCR digits look like a barcode',
    })
  } else {
    assets.push({
      kind: 'text',
      value,
      reason: 'OCR text',
    })
  }
  return assets
}

/** OCR the printed characters and return the best barcode-like token. */
export async function ocrDigits(input: ScanInput): Promise<{
  text: string
  confidence: number
  candidates: string[]
  raw: string
  humanReadable?: string
} | undefined> {
  const { url, revoke } = await toImageUrl(input)
  try {
    const worker = (await getOcrWorker()) as {
      recognize: (img: string) => Promise<{ data: { text: string; confidence: number } }>
    }
    const { data } = await worker.recognize(url)
    const raw = data.text || ''
    const candidates = extractBarcodeCandidates(raw)
    const humanReadable = extractHumanReadable(raw)
    if (candidates.length === 0 && !humanReadable) return undefined
    return {
      text: candidates[0] ?? humanReadable ?? '',
      confidence: Math.round(data.confidence || 0),
      candidates,
      raw,
      humanReadable,
    }
  } catch {
    return undefined
  } finally {
    if (revoke) URL.revokeObjectURL(url)
  }
}

/**
 * Full pipeline: decode + OCR in parallel so we can place a barcode *and*
 * any human-readable text we find. Throws only on hard load errors;
 * a "found nothing" outcome is returned as an empty-text result.
 */
export async function scanImage(input: ScanInput): Promise<ScanResult> {
  // Share one URL so File/Blob isn't read twice.
  const { url, revoke } = await toImageUrl(input)
  try {
    const [decoded, ocr] = await Promise.all([
      decodeBarcode(url),
      ocrDigits(url),
    ])

    if (decoded?.text) {
      const ocrText =
        ocr?.humanReadable &&
        normalizeCode(ocr.humanReadable) !== normalizeCode(decoded.text)
          ? ocr.humanReadable
          : ocr?.text &&
              normalizeCode(ocr.text) !== normalizeCode(decoded.text) &&
              /[A-Za-z]{2,}/.test(ocr.text)
            ? ocr.text
            : undefined
      return {
        text: decoded.text,
        source: 'barcode',
        symbology: decoded.symbology,
        confidence: ocr?.confidence,
        candidates: ocr?.candidates,
        ocrText,
      }
    }

    if (ocr?.text) {
      return {
        text: ocr.text,
        source: 'ocr',
        confidence: ocr.confidence,
        candidates: ocr.candidates,
        ocrText: ocr.humanReadable,
      }
    }
    return { text: '', source: 'ocr', candidates: [] }
  } finally {
    if (revoke) URL.revokeObjectURL(url)
  }
}

/** Release the OCR worker (call on unmount if you like; optional). */
export async function disposeScanners(): Promise<void> {
  try {
    if (cachedWorker) {
      await (cachedWorker as { terminate: () => Promise<void> }).terminate()
    }
  } catch {
    /* ignore */
  }
  cachedWorker = null
  cachedReader = null
}
