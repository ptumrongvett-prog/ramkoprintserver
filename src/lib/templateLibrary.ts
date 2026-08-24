import type { LabelDocument } from '../types/label'
import {
  checkinRelayTemplate,
  checkoutRelayTemplate,
  CheckoutConflictError,
  fetchRelayTemplate,
  heartbeatRelayTemplate,
  isControlledTemplate,
  isRelayConfigured,
  listRelayTemplates,
  newCheckoutSessionId,
  saveRelayTemplate,
  stationName,
  type MasterSourceMetadata,
  type RelayTemplate,
  type SharedSourceMetadata,
} from './relay'
import {
  cancelTemplatePrintRequest,
  claimTemplatePrintLock,
  heartbeatTemplatePrintLock,
  newPrintSessionId,
  PRINT_LOCK_ENABLED,
  PrintLockConflictError,
  releaseTemplatePrintLock,
  requestTemplatePrintAccess,
  respondToTemplatePrintRequest,
  type PrintAccessRequestResult,
} from './printLock'

/**
 * Template library with check-in versions. Local by default; when a central
 * relay is configured, check-ins are mirrored there and `pullSharedTemplates`
 * brings other stations' labels in.
 *
 * Two upload modes (stated at create/check-in):
 *  • Shared / open — anyone may open; no exclusive lock; serials still from cloud
 *  • Controlled / sequential — always from server; exclusive edit; never-repeat serials
 *
 * Browser web builds persist here via localStorage (`ramko-track-library-v1`).
 */

export type LibraryVersion = {
  version: number
  at: string
  author: string
  note: string
  doc: LabelDocument
}

export type LibraryEntry = {
  id: string
  name: string
  /** Local library organization; relay templates remain compatible without it. */
  folderId?: string
  folderName?: string
  /** Soft local marker; for Controlled templates prefer server checkedOutBy. */
  checkedOutBy?: string
  checkedOutAt?: string
  checkoutSessionId?: string
  /** This label is a Controlled (master-managed) shared source. */
  masterSource?: MasterSourceMetadata
  versions: LibraryVersion[]
}

const KEY = 'ramko-track-library-v1'
const FOLDERS_KEY = 'ramko-track-library-folders-v1'
export const DEFAULT_IMPORTED_FOLDER_ID = 'imported-packs'

export type TemplateFolder = {
  id: string
  name: string
  createdAt: string
}

export type ActiveLibrarySource = {
  templateId: string
  controlled: boolean
  mode: 'edit' | 'readonly'
  checkoutSessionId?: string
  checkedOutBy?: string
  /** Exclusive Firestore print lock session — one computer at a time. */
  printSessionId?: string
  /** True when this station holds the shared print lock. */
  printLockOk?: boolean
  /** Who holds the lock when printLockOk is false. */
  printLockedBy?: string
}

/** Stable library id for a zip/pack path so re-import upserts instead of duplicating. */
export function libraryIdFromImportPath(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
  let h = 2166136261
  for (let i = 0; i < normalized.length; i++) {
    h ^= normalized.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  const base = normalized.split('/').pop() ?? 'label'
  const slug = base
    .replace(/\.(btw|btxml|xml|zpl|json|ramko\.json)$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return `import_${slug || 'label'}_${(h >>> 0).toString(36)}`
}

export function isImportedLibraryEntry(entry: LibraryEntry): boolean {
  return entry.id.startsWith('import_')
}

export function isControlledLibraryEntry(
  entry: Pick<LibraryEntry, 'masterSource'> | null | undefined,
): boolean {
  return Boolean(entry?.masterSource?.enabled)
}

function defaultImportedFolder(): TemplateFolder {
  return {
    id: DEFAULT_IMPORTED_FOLDER_ID,
    name: 'Imported packs',
    createdAt: new Date(0).toISOString(),
  }
}

export function loadLibrary(): LibraryEntry[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as LibraryEntry[]
    return Array.isArray(parsed)
      ? parsed.map((entry) =>
          isImportedLibraryEntry(entry) && !entry.folderId
            ? {
                ...entry,
                folderId: DEFAULT_IMPORTED_FOLDER_ID,
                folderName: defaultImportedFolder().name,
              }
            : entry,
        )
      : []
  } catch {
    return []
  }
}

export function loadTemplateFolders(): TemplateFolder[] {
  try {
    const raw = localStorage.getItem(FOLDERS_KEY)
    const parsed = raw ? (JSON.parse(raw) as TemplateFolder[]) : []
    const folders = Array.isArray(parsed) ? parsed : []
    return folders.some((folder) => folder.id === DEFAULT_IMPORTED_FOLDER_ID)
      ? folders
      : [defaultImportedFolder(), ...folders]
  } catch {
    return [defaultImportedFolder()]
  }
}

function saveTemplateFolders(folders: TemplateFolder[]) {
  localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders))
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('ramko-library-changed'))
}

export function createTemplateFolder(name: string): TemplateFolder {
  const clean = name.trim().slice(0, 80)
  if (!clean) throw new Error('Enter a folder name')
  const folder = {
    id: `folder_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    name: clean,
    createdAt: new Date().toISOString(),
  }
  saveTemplateFolders([...loadTemplateFolders(), folder])
  return folder
}

/** Find a folder by name (case-insensitive) or create it. */
export function ensureTemplateFolder(name: string): TemplateFolder {
  const clean = name.trim().slice(0, 80)
  if (!clean) throw new Error('Enter a folder name')
  const existing = loadTemplateFolders().find(
    (folder) => folder.name.toLowerCase() === clean.toLowerCase(),
  )
  if (existing) return existing
  return createTemplateFolder(clean)
}

export function renameTemplateFolder(id: string, name: string): TemplateFolder {
  const clean = name.trim().slice(0, 80)
  if (!clean) throw new Error('Enter a folder name')
  const folders = loadTemplateFolders()
  const folder = folders.find((item) => item.id === id)
  if (!folder) throw new Error('Folder not found')
  const renamed = { ...folder, name: clean }
  saveTemplateFolders(folders.map((item) => (item.id === id ? renamed : item)))
  saveLibrary(
    loadLibrary().map((entry) =>
      entry.folderId === id ? { ...entry, folderName: clean } : entry,
    ),
  )
  return renamed
}

export function deleteTemplateFolder(id: string) {
  if (id === DEFAULT_IMPORTED_FOLDER_ID) {
    throw new Error('The Imported packs folder cannot be deleted')
  }
  saveLibrary(loadLibrary().filter((entry) => entry.folderId !== id))
  saveTemplateFolders(loadTemplateFolders().filter((folder) => folder.id !== id))
}

function saveLibrary(entries: LibraryEntry[]) {
  localStorage.setItem(KEY, JSON.stringify(entries))
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new Event('ramko-library-changed'))
    } catch {
      /* ignore */
    }
  }
}

export function checkInTemplate(
  doc: LabelDocument,
  author: string,
  note: string,
  existingId?: string,
  folder?: Pick<TemplateFolder, 'id' | 'name'>,
  masterSource?: MasterSourceMetadata | SharedSourceMetadata,
  skipRelayMirror = false,
): LibraryEntry {
  const lib = loadLibrary()
  const now = new Date().toISOString()
  const controlledMeta =
    masterSource?.enabled === true ? masterSource : undefined
  const clearControl = masterSource?.enabled === false

  if (existingId) {
    const idx = lib.findIndex((e) => e.id === existingId)
    if (idx >= 0) {
      const entry = lib[idx]!
      const version = (entry.versions[0]?.version ?? 0) + 1
      const next: LibraryEntry = {
        ...entry,
        name: doc.name,
        ...(folder ? { folderId: folder.id, folderName: folder.name } : {}),
        masterSource: clearControl
          ? undefined
          : controlledMeta
            ? controlledMeta
            : entry.masterSource,
        checkedOutBy: undefined,
        checkedOutAt: undefined,
        checkoutSessionId: undefined,
        versions: [
          { version, at: now, author, note, doc: structuredClone(doc) },
          ...entry.versions,
        ].slice(0, 50),
      }
      lib[idx] = next
      saveLibrary(lib)
      if (!skipRelayMirror) mirrorToRelay(next, masterSource)
      return next
    }
    // Caller supplied a stable id (e.g. import path) — create with that id.
    const entry: LibraryEntry = {
      id: existingId,
      name: doc.name,
      ...(folder ? { folderId: folder.id, folderName: folder.name } : {}),
      ...(controlledMeta ? { masterSource: controlledMeta } : {}),
      versions: [
        {
          version: 1,
          at: now,
          author,
          note: note || 'Initial check-in',
          doc: structuredClone(doc),
        },
      ],
    }
    saveLibrary([entry, ...lib])
    if (!skipRelayMirror) mirrorToRelay(entry, masterSource)
    return entry
  }
  const entry: LibraryEntry = {
    id: `lib_${Date.now().toString(36)}`,
    name: doc.name,
    ...(folder ? { folderId: folder.id, folderName: folder.name } : {}),
    ...(controlledMeta ? { masterSource: controlledMeta } : {}),
    versions: [
      {
        version: 1,
        at: now,
        author,
        note: note || 'Initial check-in',
        doc: structuredClone(doc),
      },
    ],
  }
  saveLibrary([entry, ...lib])
  if (!skipRelayMirror) mirrorToRelay(entry, masterSource)
  return entry
}

/**
 * Insert or update a library entry under a fixed id (idempotent pack import).
 * Returns whether this was a new save or an update of an existing entry.
 */
export function upsertLibraryTemplate(
  id: string,
  doc: LabelDocument,
  author: string,
  note: string,
  folder?: Pick<TemplateFolder, 'id' | 'name'>,
  opts?: { skipRelayMirror?: boolean },
): { entry: LibraryEntry; updated: boolean } {
  const existed = loadLibrary().some((e) => e.id === id)
  const entry = checkInTemplate(
    doc,
    author,
    note,
    id,
    folder,
    undefined,
    opts?.skipRelayMirror === true,
  )
  return { entry, updated: existed }
}

/** Local soft checkout — Shared / open labels only (no server lock). */
export function checkoutTemplate(
  id: string,
  user: string,
): LabelDocument | null {
  const lib = loadLibrary()
  const idx = lib.findIndex((e) => e.id === id)
  if (idx < 0) return null
  const entry = lib[idx]!
  const latest = entry.versions[0]
  if (!latest) return null
  lib[idx] = { ...entry, checkedOutBy: user }
  saveLibrary(lib)
  return structuredClone(latest.doc)
}

export function getLatest(id: string): LibraryVersion | null {
  return loadLibrary().find((e) => e.id === id)?.versions[0] ?? null
}

export function deleteLibraryEntry(id: string) {
  saveLibrary(loadLibrary().filter((e) => e.id !== id))
}

/**
 * Soft-update the latest library snapshot’s serial / sampleData (no new version).
 * Keeps left-rail thumbs in every size folder aligned with the live canvas next #.
 */
export function patchLibrarySerialPreview(
  id: string,
  doc: LabelDocument,
): boolean {
  const lib = loadLibrary()
  const idx = lib.findIndex((e) => e.id === id)
  if (idx < 0) return false
  const entry = lib[idx]!
  const latest = entry.versions[0]
  if (!latest) return false
  const nextDoc = {
    ...latest.doc,
    serial: doc.serial ? { ...doc.serial } : latest.doc.serial,
    sampleData: { ...latest.doc.sampleData, ...doc.sampleData },
  }
  const sameSerial =
    JSON.stringify(latest.doc.serial) === JSON.stringify(nextDoc.serial)
  const field = nextDoc.serial?.field
  const sameSample =
    !field || latest.doc.sampleData?.[field] === nextDoc.sampleData?.[field]
  if (sameSerial && sameSample) return false
  lib[idx] = {
    ...entry,
    versions: [{ ...latest, doc: nextDoc }, ...entry.versions.slice(1)],
  }
  saveLibrary(lib)
  return true
}

function entryLatestRank(entry: LibraryEntry): { version: number; at: number } {
  const latest = entry.versions[0]
  return {
    version: latest?.version ?? 0,
    at: Date.parse(latest?.at || '') || 0,
  }
}

/**
 * Same label name in the same folder → keep only the newest revision.
 * (Duplicate cards appear when FS01 / Controlled / re-import used different ids.)
 */
export function preferLatestLibraryEntries(
  entries: LibraryEntry[],
): LibraryEntry[] {
  const winners = new Map<string, LibraryEntry>()
  for (const entry of entries) {
    const key = `${entry.folderId || ''}::${entry.name.trim().toLowerCase()}`
    const prev = winners.get(key)
    if (!prev) {
      winners.set(key, entry)
      continue
    }
    const a = entryLatestRank(prev)
    const b = entryLatestRank(entry)
    const takeNext =
      b.version > a.version ||
      (b.version === a.version && b.at >= a.at) ||
      (b.version === a.version &&
        b.at === a.at &&
        Boolean(entry.masterSource?.enabled) &&
        !prev.masterSource?.enabled)
    if (takeNext) winners.set(key, entry)
  }
  return entries.filter((e) => {
    const key = `${e.folderId || ''}::${e.name.trim().toLowerCase()}`
    return winners.get(key)?.id === e.id
  })
}

/** Drop older duplicate name/folder cards from localStorage. Returns how many removed. */
export function pruneOlderDuplicateLibraryEntries(): number {
  const lib = loadLibrary()
  const keep = new Set(preferLatestLibraryEntries(lib).map((e) => e.id))
  if (keep.size === lib.length) return 0
  const next = lib.filter((e) => keep.has(e.id))
  const removed = lib.length - next.length
  saveLibrary(next)
  return removed
}

function applyRemoteToLibrary(t: RelayTemplate): void {
  const lib = loadLibrary()
  const idx = lib.findIndex((e) => e.id === t.id)
  const controlled = isControlledTemplate(t)
  const folder = t.folderName?.trim()
    ? ensureTemplateFolder(t.folderName.trim())
    : undefined
  const folderId = folder?.id ?? t.folderId
  const folderName = folder?.name ?? t.folderName
  const versionBlock = {
    version: t.revision,
    at: t.savedAt,
    author: t.savedBy || 'central server',
    note: controlled
      ? 'Live from Controlled master source'
      : 'Pulled from shared library',
    doc: t.doc,
  }
  if (idx < 0) {
    saveLibrary([
      {
        id: t.id,
        name: t.name,
        folderId,
        folderName,
        masterSource: controlled ? t.masterSource : undefined,
        checkedOutBy: t.checkedOutBy,
        checkedOutAt: t.checkedOutAt,
        checkoutSessionId: t.checkoutSessionId,
        versions: [versionBlock],
      },
      ...lib,
    ])
    return
  }
  const existing = lib[idx]!
  lib[idx] = {
    ...existing,
    name: t.name,
    folderId: folderId ?? existing.folderId,
    folderName: folderName ?? existing.folderName,
    masterSource: controlled ? t.masterSource : undefined,
    checkedOutBy: t.checkedOutBy,
    checkedOutAt: t.checkedOutAt,
    checkoutSessionId: t.checkoutSessionId,
    versions: [versionBlock, ...existing.versions.filter((v) => v.version !== t.revision)].slice(
      0,
      50,
    ),
  }
  saveLibrary(lib)
}

/** Best-effort push so other stations see this check-in. Never blocks saving. */
export async function syncLibraryEntry(
  entry: LibraryEntry,
  modeOverride?: MasterSourceMetadata | SharedSourceMetadata,
): Promise<void> {
  if (!isRelayConfigured()) return
  const latest = entry.versions[0]
  if (!latest) return
  const masterSource =
    modeOverride ??
    (entry.masterSource?.enabled
      ? entry.masterSource
      : ({ enabled: false } as SharedSourceMetadata))
  await saveRelayTemplate(
    entry.id,
    entry.name,
    latest.doc,
    {
      id: entry.folderId,
      name: entry.folderName,
    },
    masterSource,
  )
}

function mirrorToRelay(
  entry: LibraryEntry,
  modeOverride?: MasterSourceMetadata | SharedSourceMetadata,
) {
  void syncLibraryEntry(entry, modeOverride).catch(() => {
    /* the local check-in already succeeded */
  })
}

/**
 * Merge templates from the central server into this library.
 * Always refreshes Controlled entries from live server state (no stale cache for
 * open/print). Shared entries refresh when remote revision is newer.
 */
export async function pullSharedTemplates(): Promise<{
  added: number
  updated: number
  total: number
}> {
  const shared = await listRelayTemplates()
  const lib = loadLibrary()
  const next = [...lib]
  let added = 0
  let updated = 0

  for (const t of shared) {
    const controlled = isControlledTemplate(t)
    const folder =
      t.folderName?.trim()
        ? ensureTemplateFolder(t.folderName.trim())
        : t.folderId
          ? { id: t.folderId, name: t.folderName || t.folderId }
          : undefined
    const folderId = folder?.id ?? t.folderId
    const folderName = folder?.name ?? t.folderName
    const idx = next.findIndex((e) => e.id === t.id)
    if (idx < 0) {
      next.unshift({
        id: t.id,
        name: t.name,
        folderId,
        folderName,
        masterSource: controlled ? t.masterSource : undefined,
        checkedOutBy: t.checkedOutBy,
        checkedOutAt: t.checkedOutAt,
        checkoutSessionId: t.checkoutSessionId,
        versions: [
          {
            version: t.revision,
            at: t.savedAt,
            author: t.savedBy || 'central server',
            note: controlled
              ? 'Pulled Controlled master source'
              : 'Pulled from shared library',
            doc: t.doc,
          },
        ],
      })
      added++
      continue
    }
    const existing = next[idx]!
    // Soft local checkout on Shared entries: don't clobber in-progress edits.
    if (!controlled && existing.checkedOutBy) {
      next[idx] = {
        ...existing,
        checkedOutBy: t.checkedOutBy ?? existing.checkedOutBy,
        checkedOutAt: t.checkedOutAt ?? existing.checkedOutAt,
      }
      continue
    }
    const localVer = existing.versions[0]?.version ?? 0
    // Controlled: always take server doc + lock state (never trust local cache).
    if (controlled || t.revision > localVer) {
      next[idx] = {
        ...existing,
        name: t.name,
        folderId: folderId ?? existing.folderId,
        folderName: folderName ?? existing.folderName,
        masterSource: controlled ? t.masterSource : undefined,
        checkedOutBy: t.checkedOutBy,
        checkedOutAt: t.checkedOutAt,
        checkoutSessionId: t.checkoutSessionId,
        versions: [
          {
            version: t.revision,
            at: t.savedAt,
            author: t.savedBy || 'central server',
            note: controlled
              ? 'Updated from Controlled master (live)'
              : 'Updated from shared library',
            doc: t.doc,
          },
          ...existing.versions,
        ].slice(0, 50),
      }
      updated++
    } else {
      next[idx] = {
        ...existing,
        checkedOutBy: t.checkedOutBy,
        checkedOutAt: t.checkedOutAt,
        checkoutSessionId: t.checkoutSessionId,
        masterSource: controlled ? t.masterSource : existing.masterSource,
      }
    }
  }

  if (added || updated) saveLibrary(next)
  else saveLibrary(next) // still persist lock-state sync
  return { added, updated, total: next.length }
}

export type OpenLibraryResult =
  | {
      ok: true
      doc: LabelDocument
      source: ActiveLibrarySource
      template: RelayTemplate | null
    }
  | {
      ok: false
      conflict: true
      checkedOutBy: string
      checkedOutAt?: string
      /** Fresh doc for read-only / print-only use */
      doc: LabelDocument
      source: ActiveLibrarySource
      template: RelayTemplate
    }

/**
 * Open a library template.
 * Controlled → always re-fetch from server; acquire exclusive checkout for edit.
 * Shared → local open (no server lock).
 */
export async function openLibraryTemplate(
  id: string,
  user: string,
  opts: { preferReadonly?: boolean } = {},
): Promise<OpenLibraryResult> {
  const local = loadLibrary().find((e) => e.id === id)
  if (!local) throw new Error('Saved label not found')

  let openId = id
  let looksControlled = isControlledLibraryEntry(local)

  // Always re-check the relay when configured. Local cache can lose
  // masterSource / wrong folder (portrait 4x6) while the Controlled master
  // still lives on the server under 6x4.
  if (isRelayConfigured()) {
    try {
      const remote = await listRelayTemplates()
      const byId = remote.find((t) => t.id === id)
      const nameKey = local.name.trim().toLowerCase()
      const twin =
        byId && isControlledTemplate(byId)
          ? byId
          : remote.find(
              (t) =>
                isControlledTemplate(t) &&
                t.name.trim().toLowerCase() === nameKey,
            )
      if (twin) {
        openId = twin.id
        looksControlled = true
        applyRemoteToLibrary(twin)
      }
    } catch {
      /* fall through to local open */
    }
  }

  if (!looksControlled || !isRelayConfigured()) {
    const doc = checkoutTemplate(id, user)
    if (!doc) throw new Error('Could not open that saved label')
    return {
      ok: true,
      doc,
      source: {
        templateId: id,
        controlled: false,
        mode: 'edit',
        checkedOutBy: user,
      },
      template: null,
    }
  }

  const live = await fetchRelayTemplate(openId)
  applyRemoteToLibrary(live)

  if (!isControlledTemplate(live)) {
    // Server demoted to Shared — open without lock.
    const doc = structuredClone(live.doc)
    return {
      ok: true,
      doc,
      source: { templateId: id, controlled: false, mode: 'edit' },
      template: live,
    }
  }

  if (opts.preferReadonly) {
    return {
      ok: true,
      doc: structuredClone(live.doc),
      source: {
        templateId: openId,
        controlled: looksControlled,
        mode: 'readonly',
        checkedOutBy: live.checkedOutBy,
      },
      template: live,
    }
  }

  const sessionId = newCheckoutSessionId()
  try {
    const locked = await checkoutRelayTemplate(openId, sessionId)
    applyRemoteToLibrary(locked)
    return {
      ok: true,
      doc: structuredClone(locked.doc),
      source: {
        templateId: openId,
        controlled: true,
        mode: 'edit',
        checkoutSessionId: sessionId,
        checkedOutBy: locked.checkedOutBy || user,
      },
      template: locked,
    }
  } catch (err) {
    if (err instanceof CheckoutConflictError) {
      return {
        ok: false,
        conflict: true,
        checkedOutBy: err.checkedOutBy || 'another station',
        checkedOutAt: err.checkedOutAt ?? undefined,
        doc: structuredClone(live.doc),
        source: {
          templateId: openId,
          controlled: true,
          mode: 'readonly',
          checkedOutBy: err.checkedOutBy || undefined,
        },
        template: live,
      }
    }
    throw err
  }
}

/** Release Controlled checkout (best-effort). Optionally save new revision. */
export async function releaseLibraryCheckout(
  source: ActiveLibrarySource | null | undefined,
  opts: { doc?: LabelDocument; name?: string } = {},
): Promise<void> {
  if (!source?.controlled || !source.checkoutSessionId) return
  if (!isRelayConfigured()) return
  try {
    await checkinRelayTemplate(source.templateId, source.checkoutSessionId, {
      doc: opts.doc,
      name: opts.name,
    })
  } catch {
    /* unload / offline — lease will expire via stale reclaim */
  }
}

export async function heartbeatLibraryCheckout(
  source: ActiveLibrarySource | null | undefined,
): Promise<void> {
  if (!source?.controlled || !source.checkoutSessionId || source.mode !== 'edit') {
    return
  }
  await heartbeatRelayTemplate(source.templateId, source.checkoutSessionId)
}

/**
 * Fresh Controlled template for print — never print from a stale local copy.
 * Shared templates return the provided doc unchanged.
 */
export async function resolvePrintDocument(
  doc: LabelDocument,
  source: ActiveLibrarySource | null | undefined,
): Promise<LabelDocument> {
  if (!source?.controlled || !isRelayConfigured()) return doc
  const live = await fetchRelayTemplate(source.templateId)
  applyRemoteToLibrary(live)
  return structuredClone(live.doc)
}

/**
 * Claim exclusive Firestore print lock for a library template.
 * When PRINT_LOCK_ENABLED is false, always returns ok (FS01 + cloud serials).
 */
export async function claimLibraryPrintLock(
  source: ActiveLibrarySource,
  holderName: string,
): Promise<ActiveLibrarySource> {
  const sessionId = source.printSessionId || newPrintSessionId()
  if (!PRINT_LOCK_ENABLED) {
    return {
      ...source,
      printSessionId: sessionId,
      printLockOk: true,
      printLockedBy: undefined,
    }
  }
  try {
    await claimTemplatePrintLock({
      templateId: source.templateId,
      sessionId,
      holderName: holderName || 'station',
      station: stationName(),
    })
    return {
      ...source,
      printSessionId: sessionId,
      printLockOk: true,
      printLockedBy: undefined,
    }
  } catch (err) {
    if (err instanceof PrintLockConflictError) {
      return {
        ...source,
        printSessionId: sessionId,
        printLockOk: false,
        printLockedBy: err.holderLabel,
      }
    }
    const why = err instanceof Error ? err.message : 'cloud unreachable'
    return {
      ...source,
      printSessionId: sessionId,
      printLockOk: false,
      printLockedBy: `print lock unavailable (${why})`,
    }
  }
}

export async function releaseLibraryPrintLock(
  source: ActiveLibrarySource | null | undefined,
): Promise<void> {
  if (!PRINT_LOCK_ENABLED) return
  if (!source?.templateId || !source.printSessionId) return
  if (source.printLockOk) {
    await releaseTemplatePrintLock({
      templateId: source.templateId,
      sessionId: source.printSessionId,
    })
    return
  }
  // Not the holder — make sure we do not leave a request hanging on their screen.
  await cancelTemplatePrintRequest({
    templateId: source.templateId,
    sessionId: source.printSessionId,
  })
}

export async function heartbeatLibraryPrintLock(
  source: ActiveLibrarySource | null | undefined,
): Promise<void> {
  if (!PRINT_LOCK_ENABLED) return
  if (!source?.printLockOk || !source.printSessionId) return
  await heartbeatTemplatePrintLock({
    templateId: source.templateId,
    sessionId: source.printSessionId,
  })
}

/** Ask the current holder to hand this template over. */
export async function requestLibraryPrintAccess(
  source: ActiveLibrarySource | null | undefined,
  requesterName: string,
): Promise<PrintAccessRequestResult> {
  if (!PRINT_LOCK_ENABLED) return { status: 'free' }
  if (!source?.templateId || !source.printSessionId) {
    throw new Error('Open a library template first')
  }
  return requestTemplatePrintAccess({
    templateId: source.templateId,
    sessionId: source.printSessionId,
    requesterName: requesterName || 'station',
    station: stationName(),
  })
}

/** Holder allows (hands over) or declines a waiting station. */
export async function respondLibraryPrintRequest(
  source: ActiveLibrarySource | null | undefined,
  approve: boolean,
  holderName: string,
): Promise<{ requesterLabel: string } | null> {
  if (!PRINT_LOCK_ENABLED) return null
  if (!source?.templateId || !source.printSessionId || !source.printLockOk) {
    return null
  }
  return respondToTemplatePrintRequest({
    templateId: source.templateId,
    sessionId: source.printSessionId,
    holderName: holderName || 'the holder',
    approve,
  })
}

export async function cancelLibraryPrintRequest(
  source: ActiveLibrarySource | null | undefined,
): Promise<void> {
  if (!PRINT_LOCK_ENABLED) return
  if (!source?.templateId || !source.printSessionId) return
  await cancelTemplatePrintRequest({
    templateId: source.templateId,
    sessionId: source.printSessionId,
  })
}

export { CheckoutConflictError, isControlledTemplate, PrintLockConflictError }
