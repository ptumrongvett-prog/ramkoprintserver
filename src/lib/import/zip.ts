import { unzipSync } from 'fflate'

export type ZipLabelFile = {
  /** Full path inside the archive (forward slashes). */
  path: string
  fileName: string
  data: Uint8Array
}

const SKIP_BASENAMES = new Set([
  'thumbs.db',
  '.ds_store',
  'desktop.ini',
  '__macosx',
])

function basename(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] ?? path
}

/** True if path looks like a Ramko/BarTender label import candidate. */
export function isLabelImportPath(path: string): boolean {
  const lower = path.replace(/\\/g, '/').toLowerCase()
  if (lower.endsWith('/')) return false
  const base = basename(lower)
  if (!base || base.startsWith('.')) return false
  if (SKIP_BASENAMES.has(base)) return false
  if (lower.includes('/__macosx/')) return false

  if (lower.endsWith('.ramko.json')) return true
  if (lower.endsWith('.btw')) return true
  if (lower.endsWith('.btxml') || lower.endsWith('.xml')) return true
  if (lower.endsWith('.zpl')) return true
  if (lower.endsWith('.json')) return true
  return false
}

export function formatForImportPath(path: string): string {
  const lower = path.replace(/\\/g, '/').toLowerCase()
  if (lower.endsWith('.btw')) return 'btw'
  if (lower.endsWith('.zpl')) return 'zpl'
  if (lower.endsWith('.btxml') || lower.endsWith('.xml')) return 'btxml'
  if (lower.endsWith('.ramko.json') || lower.endsWith('.json')) return 'ramko-json'
  return 'unknown'
}

/**
 * BarTender-style pack folder that encodes WxH (e.g. `Bartender1/2x1/Fastport.btw` → `2x1`).
 * Used to mirror Finder size folders in the Template Library.
 */
export function sizeFolderFromZipPath(path: string): string | null {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  for (let i = parts.length - 2; i >= 0; i--) {
    const part = parts[i]!
    if (/^\d{1,2}(?:\.\d+)?\s*[x×]\s*\d{1,2}(?:\.\d+)?$/i.test(part.trim())) {
      return part.trim().replace(/\s*[x×]\s*/i, 'x')
    }
  }
  return null
}

/**
 * Unzip a buffer in-browser and return label files only.
 * Skips directories, OS junk (Thumbs.db, __MACOSX), and non-label extensions.
 */
export function listLabelFilesFromZip(buffer: ArrayBuffer): ZipLabelFile[] {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(new Uint8Array(buffer))
  } catch {
    throw new Error('Could not read zip archive (corrupt or unsupported)')
  }

  const out: ZipLabelFile[] = []
  for (const [rawPath, data] of Object.entries(files)) {
    const path = rawPath.replace(/\\/g, '/')
    if (!data || data.byteLength === 0) continue
    if (!isLabelImportPath(path)) continue
    out.push({
      path,
      fileName: basename(path),
      data,
    })
  }

  out.sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: 'base' }))
  return out
}
