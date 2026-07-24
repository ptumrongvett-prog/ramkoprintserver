import type { BarcodeSymbology } from '../../types/label'

/** Map BarTender symbology / object subtype strings → Ramko bwip id. */
const MAP: [RegExp, BarcodeSymbology][] = [
  [/gs1.?128|ucc.?128/i, 'gs1-128'],
  [/gs1.?data.?matrix|gs1.?datamatrix/i, 'gs1datamatrix'],
  [/gs1.?qr/i, 'gs1qrcode'],
  [/qr.?code|^qr$/i, 'qrcode'],
  [/data.?matrix|datamatrix/i, 'datamatrix'],
  [/pdf417/i, 'pdf417'],
  [/code.?128/i, 'code128'],
  [/code.?39/i, 'code39'],
  [/code.?93/i, 'code93'],
  [/ean.?13/i, 'ean13'],
  [/ean.?8/i, 'ean8'],
  [/upc.?a/i, 'upca'],
  [/upc.?e/i, 'upce'],
  [/itf.?14/i, 'itf14'],
  [/interleaved.?2.?of.?5|i2of5/i, 'interleaved2of5'],
  [/codabar/i, 'codabar'],
  [/aztec/i, 'azteccode'],
  [/maxicode/i, 'maxicode'],
  [/postnet/i, 'postnet'],
  [/planet/i, 'planet'],
]

export function mapBarTenderSymbology(raw: string | undefined): BarcodeSymbology {
  const s = raw?.trim() ?? ''
  for (const [re, id] of MAP) {
    if (re.test(s)) return id
  }
  return 'code128'
}

export function isLikelyBarcodeObject(
  type: string,
  subType?: string,
  name?: string,
): boolean {
  const t = `${type} ${subType ?? ''} ${name ?? ''}`.toLowerCase()
  return (
    t.includes('barcode') ||
    t.includes('qr') ||
    t.includes('matrix') ||
    t.includes('pdf417') ||
    t.includes('upc') ||
    t.includes('ean')
  )
}

/** Turn BarTender named field / share name into {{field}} when appropriate. */
export function toRamkoFieldRef(
  name: string,
  value: string,
): string {
  const n = name.trim()
  if (!n) return value
  const key = n
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_]/g, '')
  if (!key) return value
  if (value && !value.includes('{{') && value.length < 80) {
    return `{{${key}}}`
  }
  if (!value || value === n) return `{{${key}}}`
  return value
}

export function slugImportName(name: string): string {
  return name.replace(/\.(btw|xml|btxml|zpl|json)$/i, '').trim() || 'Imported label'
}
