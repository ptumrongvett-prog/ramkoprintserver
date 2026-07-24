import type { LabelDocument } from '../types/label'
import {
  isRelayConfigured,
  listRelayTemplates,
  saveRelayTemplate,
} from './relay'

/**
 * Template library with check-in versions. Local by default; when a central
 * relay is configured, check-ins are mirrored there and `pullSharedTemplates`
 * brings other stations' labels in.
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
  checkedOutBy?: string
  versions: LibraryVersion[]
}

const KEY = 'ramko-track-library-v1'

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


export function loadLibrary(): LibraryEntry[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as LibraryEntry[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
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
): LibraryEntry {
  const lib = loadLibrary()
  const now = new Date().toISOString()
  if (existingId) {
    const idx = lib.findIndex((e) => e.id === existingId)
    if (idx >= 0) {
      const entry = lib[idx]!
      const version = (entry.versions[0]?.version ?? 0) + 1
      const next: LibraryEntry = {
        ...entry,
        name: doc.name,
        checkedOutBy: undefined,
        versions: [
          { version, at: now, author, note, doc: structuredClone(doc) },
          ...entry.versions,
        ].slice(0, 50),
      }
      lib[idx] = next
      saveLibrary(lib)
      mirrorToRelay(next)
      return next
    }
    // Caller supplied a stable id (e.g. import path) — create with that id.
    const entry: LibraryEntry = {
      id: existingId,
      name: doc.name,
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
    mirrorToRelay(entry)

    return entry
  }
  const entry: LibraryEntry = {
    id: `lib_${Date.now().toString(36)}`,
    name: doc.name,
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
  mirrorToRelay(entry)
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
): { entry: LibraryEntry; updated: boolean } {
  const existed = loadLibrary().some((e) => e.id === id)
  const entry = checkInTemplate(doc, author, note, id)
  return { entry, updated: existed }
}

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

/** Best-effort push so other stations see this check-in. Never blocks saving. */
function mirrorToRelay(entry: LibraryEntry) {
  if (!isRelayConfigured()) return
  const latest = entry.versions[0]
  if (!latest) return
  void saveRelayTemplate(entry.id, entry.name, latest.doc).catch(() => {
    /* the local check-in already succeeded */
  })
}

/**
 * Merge templates from the central server into this library.
 * New ids are added. Existing ids refresh when the remote revision is newer
 * and the entry is not checked out locally (never clobber in-progress edits).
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
    const idx = next.findIndex((e) => e.id === t.id)
    if (idx < 0) {
      next.unshift({
        id: t.id,
        name: t.name,
        versions: [
          {
            version: t.revision,
            at: t.savedAt,
            author: 'central server',
            note: 'Pulled from shared library',
            doc: t.doc,
          },
        ],
      })
      added++
      continue
    }
    const existing = next[idx]!
    if (existing.checkedOutBy) continue
    const localVer = existing.versions[0]?.version ?? 0
    if (t.revision <= localVer) continue
    next[idx] = {
      ...existing,
      name: t.name,
      versions: [
        {
          version: t.revision,
          at: t.savedAt,
          author: 'central server',
          note: 'Updated from shared library',
          doc: t.doc,
        },
        ...existing.versions,
      ].slice(0, 50),
    }
    updated++
  }

  if (added || updated) saveLibrary(next)
  return { added, updated, total: next.length }
}
