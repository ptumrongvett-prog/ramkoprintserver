/**
 * Persist exported/saved files to the shop file share via the Vite/print bridge.
 *
 * Browsers cannot read/write UNC paths directly. The local bridge handles:
 *   POST /__ramko/save            → write under \\FS01\production\RamkoPrintServer
 *   GET  /__ramko/templates/list  → scan templates\ folders + .ramko.json
 *   GET  /__ramko/templates/file  → read one template (friend PCs use the host)
 */

export const DEFAULT_FILE_ROOT = '\\\\FS01\\production\\RamkoPrintServer'
export const SAVE_ENDPOINT = '/__ramko/save'
export const TEMPLATES_LIST_ENDPOINT = '/__ramko/templates/list'
export const TEMPLATES_FILE_ENDPOINT = '/__ramko/templates/file'

export type FileCategory =
  | 'templates'
  | 'png'
  | 'pdf'
  | 'zpl'
  | 'tspl'
  | 'working'
  | 'imports'
  | 'other'

const CATEGORY_DIR: Record<FileCategory, string> = {
  templates: 'templates',
  png: 'exports/png',
  pdf: 'exports/pdf',
  zpl: 'exports/zpl',
  tspl: 'exports/tspl',
  working: 'working',
  imports: 'imports',
  other: 'exports/other',
}

const ROOT_KEY = 'ramko-file-root'

export function getFileRoot(): string {
  try {
    const saved = localStorage.getItem(ROOT_KEY)?.trim()
    if (saved) return saved
  } catch {
    /* ignore */
  }
  return DEFAULT_FILE_ROOT
}

export function setFileRoot(root: string) {
  localStorage.setItem(ROOT_KEY, root.trim())
}

export function categoryForFilename(filename: string): FileCategory {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.ramko.json') || lower.endsWith('.json')) return 'templates'
  if (lower.endsWith('.png')) return 'png'
  if (lower.endsWith('.pdf')) return 'pdf'
  if (lower.endsWith('.zpl')) return 'zpl'
  if (lower.endsWith('.tspl') || lower.endsWith('.txt')) {
    return lower.endsWith('.tspl') ? 'tspl' : 'other'
  }
  return 'other'
}

/**
 * Label size → share folder name under templates\ (matches shop pack: 1x0.5, 4x2…).
 * Dimensions are mm (LabelDocument.size).
 */
export function sizeFolderFromMm(wMm: number, hMm: number): string {
  const fmt = (mm: number) => {
    const inches = mm / 25.4
    const rounded = Math.round(inches * 1000) / 1000
    return String(Number(rounded.toFixed(3)))
  }
  const name = `${fmt(wMm)}x${fmt(hMm)}`
  // Keep path-safe; deny empty / traversal
  return name.replace(/[<>:"|?*\\/]/g, '_') || 'custom'
}

/** Parse size-folder names like `2x1`, `1x0.5`, `4×2` → mm. */
export function sizeMmFromFolderName(
  name: string,
): { w: number; h: number } | null {
  const m = name
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i)
  if (!m) return null
  const wIn = Number(m[1])
  const hIn = Number(m[2])
  if (!(wIn > 0) || !(hIn > 0)) return null
  return { w: (wIn * 25.4 * 1000) / 1000, h: (hIn * 25.4 * 1000) / 1000 }
}

export type PersistOptions = {
  category?: FileCategory
  /** Extra subfolder under the category (e.g. size folder `4x2` for templates). */
  subfolder?: string
}

function bridgeBaseUrl(): string {
  // Same origin as Vite / print-bridge middleware.
  return ''
}

export type PersistResult = {
  ok: boolean
  path?: string
  error?: string
  via: 'share' | 'download'
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function categoryPath(
  category: FileCategory,
  subfolder?: string,
): string {
  const base = CATEGORY_DIR[category] ?? CATEGORY_DIR.other
  const sub = subfolder?.trim().replace(/[<>:"|?*\\/]/g, '_').replace(/^\.+/, '')
  return sub ? `${base}/${sub}` : base
}

/** Write a file to the RamkoPrintServer share. Throws if the bridge is down. */
export async function persistBlobToShare(
  blob: Blob,
  filename: string,
  categoryOrOpts: FileCategory | PersistOptions = categoryForFilename(filename),
): Promise<string> {
  const opts: PersistOptions =
    typeof categoryOrOpts === 'string'
      ? { category: categoryOrOpts }
      : categoryOrOpts
  const category = opts.category ?? categoryForFilename(filename)
  const data = await blobToBase64(blob)
  // Hard timeout — a hung UNC/bridge used to leave the Save dialog stuck on “Saving…”.
  const res = await fetch(`${bridgeBaseUrl()}${SAVE_ENDPOINT}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      root: getFileRoot(),
      category: categoryPath(category, opts.subfolder),
      filename,
      encoding: 'base64',
      data,
    }),
    signal: AbortSignal.timeout(8000),
  })
  const body = (await res.json()) as { ok?: boolean; path?: string; error?: string }
  if (!res.ok || !body.ok || !body.path) {
    throw new Error(body.error || `Save to share failed (${res.status})`)
  }
  return body.path
}

export async function persistTextToShare(
  text: string,
  filename: string,
  categoryOrOpts: FileCategory | PersistOptions = categoryForFilename(filename),
): Promise<string> {
  return persistBlobToShare(
    new Blob([text], { type: 'text/plain;charset=utf-8' }),
    filename,
    categoryOrOpts,
  )
}
