import type { LabelDocument } from '../types/label'

/** Centralized template library with check-in versions (local). */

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
      return next
    }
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
  return entry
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
