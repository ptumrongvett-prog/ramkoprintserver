import { importBtxmlXml, importRamkoJson, type BtxmlImportResult } from './btxml'
import { importBtwBuffer, isBtwBuffer } from './btw'
import { importZpl } from './zpl'

export type ImportResult = BtxmlImportResult & {
  format: string
}

export const IMPORT_ACCEPT =
  '.json,.ramko.json,.btw,.xml,.btxml,.zpl,.txt,application/json,text/xml,text/plain'

export function importLabelFromText(
  text: string,
  fileName: string,
): ImportResult {
  const lower = fileName.toLowerCase()

  if (lower.endsWith('.zpl') || (lower.endsWith('.txt') && text.includes('^XA'))) {
    const r = importZpl(text, fileName)
    return { ...r, format: 'zpl' }
  }

  if (
    lower.endsWith('.xml') ||
    lower.endsWith('.btxml') ||
    text.includes('<XMLScript') ||
    text.includes('<Response') ||
    text.includes('GetFormatProperties')
  ) {
    const r = importBtxmlXml(text, fileName)
    return { ...r, format: 'btxml' }
  }

  if (lower.endsWith('.json') || text.trimStart().startsWith('{')) {
    const r = importRamkoJson(text)
    return { ...r, format: 'ramko-json' }
  }

  throw new Error(
    'Unknown text format. Use .ramko.json, BarTender BTXML .xml, .btw, or .zpl',
  )
}

export async function importLabelFromFile(file: File): Promise<ImportResult> {
  const name = file.name
  const lower = name.toLowerCase()

  if (lower.endsWith('.btw')) {
    const buf = await file.arrayBuffer()
    const r = await importBtwBuffer(buf, name)
    return { ...r, format: 'btw' }
  }

  if (lower.endsWith('.btw') === false && file.type === 'application/octet-stream') {
    const buf = await file.arrayBuffer()
    if (isBtwBuffer(buf)) {
      const r = await importBtwBuffer(buf, name)
      return { ...r, format: 'btw' }
    }
  }

  const text = await file.text()
  return importLabelFromText(text, name)
}

export function summarizeImportWarnings(warnings: string[]): string {
  if (warnings.length === 0) return ''
  if (warnings.length === 1) return warnings[0]!
  return `${warnings[0]} (+${warnings.length - 1} more — see BARTENDER-IMPORT.md)`
}

export { importBtxmlXml, importBtwBuffer, importZpl, importRamkoJson }
