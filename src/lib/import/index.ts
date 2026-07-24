import { importBtxmlXml, importRamkoJson, type BtxmlImportResult } from './btxml'
import { importBtwBuffer, isBtwBuffer } from './btw'
import { importZpl } from './zpl'
import {
  formatForImportPath,
  listLabelFilesFromZip,
  type ZipLabelFile,
} from './zip'

export type ImportResult = BtxmlImportResult & {
  format: string
}

export type ImportPickItem = {
  path: string
  name: string
  format: string
}

/** Outcome of choosing a file (or zip) from the Import button. */
export type PreparedImport =
  | { kind: 'single'; result: ImportResult }
  | {
      kind: 'pick'
      zipName: string
      items: ImportPickItem[]
      load: (path: string) => Promise<ImportResult>
    }

export const IMPORT_ACCEPT =
  '.json,.ramko.json,.btw,.xml,.btxml,.zpl,.txt,.zip,application/json,text/xml,text/plain,application/zip,application/x-zip-compressed'

function decodeUtf8(data: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(data)
}

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  ) as ArrayBuffer
}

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
    'Unknown text format. Use .ramko.json, BarTender BTXML .xml, .btw, .zpl, or a .zip of labels',
  )
}

/** Import from raw bytes (used for zip entries and tests). */
export async function importLabelFromBytes(
  data: Uint8Array,
  fileName: string,
  pathHint?: string,
): Promise<ImportResult> {
  const lower = fileName.toLowerCase()
  const hint = pathHint || fileName

  if (lower.endsWith('.btw')) {
    const r = await importBtwBuffer(toArrayBuffer(data), fileName, {
      pathHint: hint,
    })
    return { ...r, format: 'btw' }
  }

  const text = decodeUtf8(data)
  return importLabelFromText(text, fileName)
}

function isZipFile(file: File): boolean {
  const lower = file.name.toLowerCase()
  return (
    lower.endsWith('.zip') ||
    file.type === 'application/zip' ||
    file.type === 'application/x-zip-compressed'
  )
}

function preparedFromZipEntries(
  zipName: string,
  entries: ZipLabelFile[],
): PreparedImport {
  const byPath = new Map(entries.map((e) => [e.path, e]))
  const items: ImportPickItem[] = entries.map((e) => ({
    path: e.path,
    name: e.fileName,
    format: formatForImportPath(e.path),
  }))

  const load = async (path: string): Promise<ImportResult> => {
    const entry = byPath.get(path)
    if (!entry) throw new Error(`Zip entry not found: ${path}`)
    return importLabelFromBytes(entry.data, entry.fileName, entry.path)
  }

  return { kind: 'pick', zipName, items, load }
}

async function importFromZipBuffer(
  buffer: ArrayBuffer,
  zipName: string,
): Promise<PreparedImport> {
  const entries = listLabelFilesFromZip(buffer)
  if (entries.length === 0) {
    throw new Error(
      'No label files in zip. Expected .btw, .xml/.btxml, .zpl, or .ramko.json / .json',
    )
  }
  if (entries.length === 1) {
    const only = entries[0]!
    return {
      kind: 'single',
      result: await importLabelFromBytes(only.data, only.fileName, only.path),
    }
  }
  return preparedFromZipEntries(zipName, entries)
}

/**
 * Prepare an import from a user-selected file.
 * Zips with multiple labels return a picker list; a single label (file or zip) opens directly.
 */
export async function prepareImport(file: File): Promise<PreparedImport> {
  if (isZipFile(file)) {
    return importFromZipBuffer(await file.arrayBuffer(), file.name)
  }
  return { kind: 'single', result: await importLabelFromFile(file) }
}

export async function importLabelFromFile(file: File): Promise<ImportResult> {
  const name = file.name
  const lower = name.toLowerCase()

  if (isZipFile(file)) {
    const prepared = await importFromZipBuffer(await file.arrayBuffer(), name)
    if (prepared.kind === 'single') return prepared.result
    throw new Error(
      `Zip contains ${prepared.items.length} labels — pick one in the import dialog`,
    )
  }

  if (lower.endsWith('.btw')) {
    const buf = await file.arrayBuffer()
    const r = await importBtwBuffer(buf, name, { pathHint: name })
    return { ...r, format: 'btw' }
  }

  if (lower.endsWith('.btw') === false && file.type === 'application/octet-stream') {
    const buf = await file.arrayBuffer()
    if (isBtwBuffer(buf)) {
      const r = await importBtwBuffer(buf, name, { pathHint: name })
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
export { guessSizeFromPath } from './btw'
export { listLabelFilesFromZip, isLabelImportPath } from './zip'
export {
  importAllAsLibraryTemplates,
  type ImportAsTemplatesResult,
} from './asTemplates'
