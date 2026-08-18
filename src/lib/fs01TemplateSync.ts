/**
 * Pull .ramko.json templates from \\FS01\…\templates via the Vite/print bridge.
 * Friend PCs do not need the share mapped — they hit the host that can see FS01.
 *
 * If the same label name is already Controlled on the relay, keep Controlled
 * metadata and never let a lower FS01 serial rewind the sequence.
 */

import { importRamkoJson } from './import/btxml'
import { sizeFolderFromZipPath } from './import/zip'
import { sizeFolderFromMm } from './fileArchive'
import {
  isControlledTemplate,
  listRelayTemplates,
  type RelayTemplate,
} from './relay'
import { counterIdForDoc } from './serial'
import {
  checkInTemplate,
  DEFAULT_IMPORTED_FOLDER_ID,
  deleteLibraryEntry,
  deleteTemplateFolder,
  ensureTemplateFolder,
  libraryIdFromImportPath,
  loadLibrary,
  loadTemplateFolders,
  upsertLibraryTemplate,
} from './templateLibrary'
import type { LabelDocument } from '../types/label'

export const TEMPLATES_LIST_ENDPOINT = '/__ramko/templates/list'
export const TEMPLATES_FILE_ENDPOINT = '/__ramko/templates/file'

const CACHE_KEY = 'ramko-fs01-templates-sync-v1'

export type ShareTemplateInfo = {
  path: string
  name: string
  mtimeMs: number
  bytes: number
}

export type Fs01SyncResult = {
  scanned: number
  added: number
  updated: number
  skipped: number
  failed: number
  /** Local size folders removed because they are gone from FS01. */
  removedFolders: number
  /** Library cards removed because the share file/folder is gone. */
  removedEntries: number
  /** Size folders that received a new/updated template (e.g. `2x1`). */
  folderNames: string[]
  /** Every size folder currently on the share under templates\. */
  shareFolders: string[]
  error?: string
}

const FS01_SYNCED_EVENT = 'ramko-fs01-synced'

export function dispatchFs01Synced(folderNames: string[]) {
  if (typeof window === 'undefined' || !folderNames.length) return
  try {
    window.dispatchEvent(
      new CustomEvent(FS01_SYNCED_EVENT, { detail: { folderNames } }),
    )
  } catch {
    /* ignore */
  }
}

export function onFs01Synced(
  handler: (folderNames: string[]) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined
  const listener = (e: Event) => {
    const names = (e as CustomEvent<{ folderNames?: string[] }>).detail
      ?.folderNames
    if (Array.isArray(names) && names.length) handler(names)
  }
  window.addEventListener(FS01_SYNCED_EVENT, listener)
  return () => window.removeEventListener(FS01_SYNCED_EVENT, listener)
}

type SyncCache = {
  /** relative path → last imported mtimeMs */
  mtimes: Record<string, number>
}

function loadCache(): SyncCache {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return { mtimes: {} }
    const parsed = JSON.parse(raw) as SyncCache
    return {
      mtimes:
        parsed?.mtimes && typeof parsed.mtimes === 'object' ? parsed.mtimes : {},
    }
  } catch {
    return { mtimes: {} }
  }
}

function saveCache(cache: SyncCache) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
}

async function listShareTemplates(): Promise<{
  files: ShareTemplateInfo[]
  folders: string[]
}> {
  const res = await fetch(TEMPLATES_LIST_ENDPOINT, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  })
  const body = (await res.json().catch(() => null)) as {
    ok?: boolean
    error?: string
    files?: ShareTemplateInfo[]
    folders?: string[]
  } | null
  if (!res.ok || !body?.ok) {
    throw new Error(
      body?.error ||
        `FS01 templates list failed (${res.status}). Is the host able to reach the share?`,
    )
  }
  const files = Array.isArray(body.files) ? body.files : []
  const folders = Array.isArray(body.folders)
    ? body.folders.filter((n) => typeof n === 'string' && n.trim())
    : []
  return { files, folders }
}

/**
 * Folder under templates\ for a share path.
 * `templates/1x1/foo.ramko.json` → `1x1` (any FS01 child folder, not only WxH).
 */
export function templateFolderFromSharePath(relPath: string): string | null {
  const parts = relPath.replace(/\\/g, '/').split('/').filter(Boolean)
  const ti = parts.findIndex((p) => p.toLowerCase() === 'templates')
  if (ti >= 0) {
    const folder = parts[ti + 1]
    const file = parts[ti + 2]
    if (folder && file) return folder
  }
  return sizeFolderFromZipPath(relPath)
}

async function readShareTemplate(relPath: string): Promise<{
  text: string
  mtimeMs: number
}> {
  const url = `${TEMPLATES_FILE_ENDPOINT}?path=${encodeURIComponent(relPath)}`
  const res = await fetch(url, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  })
  const body = (await res.json().catch(() => null)) as {
    ok?: boolean
    error?: string
    text?: string
    mtimeMs?: number
  } | null
  if (!res.ok || !body?.ok || typeof body.text !== 'string') {
    throw new Error(body?.error || `Could not read ${relPath}`)
  }
  return { text: body.text, mtimeMs: Number(body.mtimeMs) || 0 }
}

/** Same filename convention as auto-save after print. */
export function shareTemplateFilename(doc: Pick<LabelDocument, 'name'>): string {
  return `${doc.name
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-|-$/g, '') || 'label'}.ramko.json`
}

/** Relative path under the RamkoPrintServer share root. */
export function shareTemplateRelPath(doc: LabelDocument): string {
  const sizeFolder = sizeFolderFromMm(doc.size.w, doc.size.h)
  return `templates/${sizeFolder}/${shareTemplateFilename(doc)}`
}

/**
 * Load the latest .ramko.json for this label from FS01 (via the host bridge).
 * Returns null if the share is unreachable or the file is missing.
 */
export async function fetchShareLabelDocument(
  hint: LabelDocument,
): Promise<LabelDocument | null> {
  try {
    const { text } = await readShareTemplate(shareTemplateRelPath(hint))
    const parsed = JSON.parse(text) as LabelDocument
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.elements)) {
      return null
    }
    return {
      ...hint,
      ...parsed,
      name: String(parsed.name || hint.name).trim() || hint.name,
      sampleData: { ...(hint.sampleData || {}), ...(parsed.sampleData || {}) },
    }
  } catch {
    return null
  }
}

function serialStart(doc: LabelDocument | undefined): number {
  const n = doc?.serial?.start
  return Number.isFinite(n) ? Math.floor(Number(n)) : 0
}

/** Keep the highest next-serial among share / local / Controlled relay copies. */
function mergeDocForSync(
  shareDoc: LabelDocument,
  existingDoc: LabelDocument | undefined,
  controlledTwin: RelayTemplate | undefined,
): LabelDocument {
  const start = Math.max(
    serialStart(shareDoc),
    serialStart(existingDoc),
    serialStart(controlledTwin?.doc),
  )
  const base =
    (existingDoc?.elements?.length ?? 0) > (shareDoc.elements?.length ?? 0)
      ? existingDoc!
      : shareDoc
  if (!base.serial && !shareDoc.serial && !controlledTwin?.doc?.serial) {
    return base
  }
  const serial =
    base.serial ||
    shareDoc.serial ||
    controlledTwin?.doc?.serial ||
    undefined
  if (!serial) return base
  return { ...base, serial: { ...serial, start } }
}

/**
 * Left rail = FS01 only.
 * Drop every library card / size folder that is not under
 * \\FS01\production\RamkoPrintServer\templates (including bundled shop pack,
 * zip imports, and orphan Controlled copies). Share list is source of truth.
 */
function pruneLibraryToFs01Share(
  shareFolderNames: string[],
  livePaths: Set<string>,
): { removedFolders: number; removedEntries: number } {
  const keepFolderNames = new Set(
    shareFolderNames.map((n) => n.trim().toLowerCase()).filter(Boolean),
  )
  const keepIds = new Set(
    [...livePaths].map((p) => libraryIdFromImportPath(p)),
  )
  /** Basename without .ramko.json — keep Controlled copies that match a live file. */
  const keepNames = new Set<string>()
  for (const p of livePaths) {
    const base = p.replace(/\\/g, '/').split('/').pop() || ''
    const name = base
      .replace(/\.ramko\.json$/i, '')
      .replace(/\.json$/i, '')
      .trim()
      .toLowerCase()
    if (name) keepNames.add(name)
  }

  let removedEntries = 0
  for (const entry of loadLibrary()) {
    if (keepIds.has(entry.id)) continue
    if (keepNames.has(entry.name.trim().toLowerCase())) continue
    deleteLibraryEntry(entry.id)
    removedEntries++
  }

  let removedFolders = 0
  for (const folder of loadTemplateFolders()) {
    if (folder.id === DEFAULT_IMPORTED_FOLDER_ID) continue
    if (keepFolderNames.has(folder.name.trim().toLowerCase())) continue
    deleteTemplateFolder(folder.id)
    removedFolders++
  }

  return { removedFolders, removedEntries }
}

/**
 * Scan FS01 templates\ and upsert new/changed .ramko.json into this browser’s library.
 */
export async function syncTemplatesFromFs01(
  author = 'FS01',
): Promise<Fs01SyncResult> {
  const result: Fs01SyncResult = {
    scanned: 0,
    added: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    removedFolders: 0,
    removedEntries: 0,
    folderNames: [],
    shareFolders: [],
  }
  const touchedFolders = new Set<string>()
  const shareFolders = new Set<string>()

  let files: ShareTemplateInfo[]
  let listedFolders: string[]
  try {
    const listed = await listShareTemplates()
    files = listed.files
    listedFolders = listed.folders
  } catch (err) {
    return {
      ...result,
      error: err instanceof Error ? err.message : 'FS01 list failed',
    }
  }

  // Left rail = every folder under \\FS01\…\templates (even if empty).
  for (const name of listedFolders) shareFolders.add(name)
  for (const file of files) {
    const sizeName = templateFolderFromSharePath(file.path)
    if (sizeName) shareFolders.add(sizeName)
  }
  result.shareFolders = [...shareFolders].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  )
  for (const name of result.shareFolders) {
    ensureTemplateFolder(name)
  }

  /** name(lower) → Controlled relay template */
  const controlledByName = new Map<string, RelayTemplate>()
  try {
    const remote = await listRelayTemplates()
    for (const t of remote) {
      if (!isControlledTemplate(t)) continue
      controlledByName.set(t.name.trim().toLowerCase(), t)
    }
  } catch {
    /* relay optional for design sync; serial protection degraded */
  }

  result.scanned = files.length
  const cache = loadCache()
  const nextMtimes: Record<string, number> = {}
  const livePaths = new Set(files.map((f) => f.path))

  for (const file of files) {
    const sizeName = templateFolderFromSharePath(file.path)
    const id = libraryIdFromImportPath(file.path)
    const existing = loadLibrary().find((e) => e.id === id)
    const prev = cache.mtimes[file.path]
    const folderReady =
      !sizeName ||
      (existing?.folderId &&
        existing.folderName?.toLowerCase() === sizeName.toLowerCase())

    // Skip only when the file is unchanged AND still present in the right folder.
    // Otherwise a deleted library card (or wrong folder) would never come back.
    if (
      prev != null &&
      prev === file.mtimeMs &&
      existing &&
      folderReady
    ) {
      result.skipped++
      nextMtimes[file.path] = prev
      continue
    }

    try {
      const { text, mtimeMs } = await readShareTemplate(file.path)
      const imported = importRamkoJson(text)
      const folder = sizeName ? ensureTemplateFolder(sizeName) : undefined
      const localEls = existing?.versions[0]?.doc.elements?.length ?? 0
      const shareEls = imported.doc.elements?.length ?? 0
      if (
        existing &&
        folderReady &&
        localEls > shareEls &&
        !controlledByName.size
      ) {
        result.skipped++
        nextMtimes[file.path] = mtimeMs || file.mtimeMs
        continue
      }

      const nameKey = imported.doc.name.trim().toLowerCase()
      const controlledTwin =
        controlledByName.get(nameKey) ||
        (existing && isControlledLibraryName(existing)
          ? controlledByName.get(existing.name.trim().toLowerCase())
          : undefined)

      const merged = mergeDocForSync(
        imported.doc,
        existing?.versions[0]?.doc,
        controlledTwin,
      )

      if (controlledTwin?.masterSource?.enabled) {
        checkInTemplate(
          merged,
          author,
          `Synced from FS01 · ${file.path} (Controlled)`,
          id,
          folder,
          {
            enabled: true,
            counterId:
              controlledTwin.masterSource.counterId ||
              counterIdForDoc(merged) ||
              undefined,
            serialField:
              controlledTwin.masterSource.serialField ||
              merged.serial?.field,
            createdAt:
              controlledTwin.masterSource.createdAt ||
              new Date().toISOString(),
            createdBy:
              controlledTwin.masterSource.createdBy || author,
          },
          true,
        )
        // Also refresh the relay Controlled id so open-from-master stays live.
        if (controlledTwin.id !== id) {
          checkInTemplate(
            merged,
            author,
            `Synced from FS01 · aligned Controlled`,
            controlledTwin.id,
            folder,
            {
              enabled: true,
              counterId:
                controlledTwin.masterSource.counterId ||
                counterIdForDoc(merged) ||
                undefined,
              serialField:
                controlledTwin.masterSource.serialField ||
                merged.serial?.field,
              createdAt: controlledTwin.masterSource.createdAt,
              createdBy: controlledTwin.masterSource.createdBy,
            },
            true,
          )
        }
        result.updated++
      } else {
        const { updated } = upsertLibraryTemplate(
          id,
          merged,
          author,
          `Synced from FS01 · ${file.path}`,
          folder,
          { skipRelayMirror: true },
        )
        if (updated) result.updated++
        else result.added++
      }
      nextMtimes[file.path] = mtimeMs || file.mtimeMs
      if (sizeName) touchedFolders.add(sizeName)
    } catch {
      result.failed++
      // Keep prior mtime so a transient read error does not force a loop;
      // missing library entries still retry next pass (no cache write above).
      if (prev != null) nextMtimes[file.path] = prev
    }
  }

  // Drop everything that is not a live file under \\FS01\…\templates.
  const pruned = pruneLibraryToFs01Share(result.shareFolders, livePaths)
  result.removedFolders = pruned.removedFolders
  result.removedEntries = pruned.removedEntries

  // Drop cache for files removed from the share so a later re-add reimports.
  for (const pathKey of Object.keys(cache.mtimes)) {
    if (!livePaths.has(pathKey) && nextMtimes[pathKey] == null) {
      /* intentionally omitted from nextMtimes */
    }
  }

  saveCache({ mtimes: nextMtimes })
  result.folderNames = [...touchedFolders].sort((a, b) => a.localeCompare(b))
  // Expand folders that gained files. Removals already emit ramko-library-changed.
  if (result.added || result.updated) {
    dispatchFs01Synced(result.folderNames)
  }
  return result
}

/** Open gallery folders that match size names currently on FS01. */
export function revealShareFolders(folderNames: string[]) {
  dispatchFs01Synced(folderNames)
}

function isControlledLibraryName(entry: {
  masterSource?: { enabled?: boolean }
  name: string
}): boolean {
  return Boolean(entry.masterSource?.enabled)
}
