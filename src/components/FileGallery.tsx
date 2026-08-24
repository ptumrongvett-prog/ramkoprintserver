/**
 * BarTender-style File Gallery: folder tree + breadcrumbs + card grid.
 * Used for Labels (print portal) and Build (designer) browse mode.
 */
import { useEffect, useMemo, useState } from 'react'
import type { LabelDocument } from '../types/label'
import { formatSizeInches } from '../lib/import/btw'
import { CLOUD_SERIAL_PEEK_EVENT } from '../lib/cloudSerials'
import { counterIdForDoc } from '../lib/serial'
import { onFs01Synced } from '../lib/fs01TemplateSync'
import { sizeFolderFromMm } from '../lib/fileArchive'
import {
  DEFAULT_IMPORTED_FOLDER_ID,
  loadLibrary,
  loadTemplateFolders,
  preferLatestLibraryEntries,
  pruneOlderDuplicateLibraryEntries,
  pullSharedTemplates,
  type LibraryEntry,
  type TemplateFolder,
} from '../lib/templateLibrary'
import { LibraryThumbImg } from './TemplateGallery'

const ROOT_LABEL = 'Bartender1'
const VIEW_KEY = 'ramko-file-gallery-view-v1'
const SORT_KEY = 'ramko-file-gallery-sort-v1'
const GROUP_KEY = 'ramko-file-gallery-group-v1'

type ViewMode = 'grid' | 'list'
type SortMode = 'name' | 'date' | 'size'
type GroupMode = 'none' | 'size'
type NavSel = { kind: 'home' } | { kind: 'root' } | { kind: 'folder'; folderId: string }

type Props = {
  activeName?: string
  activeTemplateId?: string | null
  activeThumbDoc?: LabelDocument | null
  onPickLibrary: (doc: LabelDocument, entry: LibraryEntry) => void
  onSyncFs01?: () => Promise<void> | void
  libraryEpoch?: number
  /** Bumped on login — reset navigation to Home. */
  homeKey?: number
  /** Floor users open on Home (not Bartender1 root). */
  startAtHome?: boolean
  /** When set, show a control to leave browse mode (designer canvas). */
  onOpenEditor?: () => void
}

const I = {
  folder: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path
        fill="currentColor"
        d="M1.5 3.5A1.5 1.5 0 0 1 3 2h3.1l1.4 1.5H13A1.5 1.5 0 0 1 14.5 5v6A1.5 1.5 0 0 1 13 12.5H3A1.5 1.5 0 0 1 1.5 11z"
      />
    </svg>
  ),
  home: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path
        fill="currentColor"
        d="M8 1.5 14.5 7H12v6.5H9.5V9h-3v4.5H4V7H1.5z"
      />
    </svg>
  ),
  chevron: (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
      <path
        fill="currentColor"
        d="M6 3.5 10.5 8 6 12.5 4.9 11.4 8.3 8 4.9 4.6z"
      />
    </svg>
  ),
  refresh: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path
        fill="currentColor"
        d="M8 2.5A5.5 5.5 0 1 0 13.5 8h-1.6A3.9 3.9 0 1 1 8 4.1V6l3-2.5L8 1z"
      />
    </svg>
  ),
  search: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path
        fill="currentColor"
        d="M7 1.5a5.5 5.5 0 0 1 4.3 8.9l3.1 3.2-1.1 1.1-3.2-3.1A5.5 5.5 0 1 1 7 1.5zm0 1.6a3.9 3.9 0 1 0 0 7.8 3.9 3.9 0 0 0 0-7.8z"
      />
    </svg>
  ),
  grid: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path
        fill="currentColor"
        d="M1.5 1.5h6v6h-6zm7 0h6v6h-6zm-7 7h6v6h-6zm7 0h6v6h-6z"
      />
    </svg>
  ),
  list: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path
        fill="currentColor"
        d="M1.5 2.5h4v4h-4zm5.5.75h8v2.5h-8zM1.5 9.5h4v4h-4zm5.5.75h8v2.5h-8z"
      />
    </svg>
  ),
}

function loadPref<T extends string>(key: string, allowed: T[], fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (raw && (allowed as string[]).includes(raw)) return raw as T
  } catch {
    /* ignore */
  }
  return fallback
}

function savePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* ignore */
  }
}

function compareFolderNames(a: string, b: string): number {
  const parse = (name: string) => {
    const m = name
      .trim()
      .match(/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i)
    if (!m) return null
    return {
      w: Number(m[1]),
      h: Number(m[2]),
      area: Number(m[1]) * Number(m[2]),
    }
  }
  const pa = parse(a)
  const pb = parse(b)
  if (pa && pb) {
    return pa.area - pb.area || pa.w - pb.w || pa.h - pb.h || a.localeCompare(b)
  }
  if (pa && !pb) return -1
  if (!pa && pb) return 1
  return a.localeCompare(b, undefined, { sensitivity: 'base' })
}

function entryBelongsInFolder(entry: LibraryEntry, folder: TemplateFolder): boolean {
  const folderKey = folder.name.trim().toLowerCase()
  if (entry.folderId === folder.id) return true
  if (entry.folderName?.trim().toLowerCase() === folderKey) return true
  // Stale cache may keep the wrong folderName after an orientation swap —
  // still show the card under the size that matches the document.
  const doc = entry.versions[0]?.doc
  if (doc?.size) {
    const sizeKey = sizeFolderFromMm(doc.size.w, doc.size.h).toLowerCase()
    if (sizeKey === folderKey) return true
  }
  return false
}

function entrySizeLabel(entry: LibraryEntry): string {
  const doc = entry.versions[0]?.doc
  if (!doc) return 'Unknown size'
  return formatSizeInches(doc.size.w, doc.size.h)
}

function entryDate(entry: LibraryEntry): number {
  return Date.parse(entry.versions[0]?.at || '') || 0
}

function formatCardDate(entry: LibraryEntry): string {
  const t = entryDate(entry)
  if (!t) return ''
  try {
    return new Date(t).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch {
    return ''
  }
}

async function refreshLibrarySerialPeeks(entries: LibraryEntry[]) {
  const { fetchCloudNext } = await import('../lib/cloudSerials')
  const seen = new Set<string>()
  const jobs: Promise<unknown>[] = []
  for (const entry of entries) {
    const d = entry.versions[0]?.doc
    if (!d?.serial) continue
    const id = counterIdForDoc(d)
    if (!id || seen.has(id)) continue
    seen.add(id)
    jobs.push(fetchCloudNext(id, d.serial.start).catch(() => null))
  }
  if (jobs.length) await Promise.all(jobs)
}

export function FileGallery({
  activeName,
  activeTemplateId = null,
  activeThumbDoc = null,
  onPickLibrary,
  onSyncFs01,
  libraryEpoch = 0,
  homeKey = 0,
  startAtHome = false,
  onOpenEditor,
}: Props) {
  const [library, setLibrary] = useState<LibraryEntry[]>(() =>
    preferLatestLibraryEntries(loadLibrary()),
  )
  const [folders, setFolders] = useState<TemplateFolder[]>(() =>
    loadTemplateFolders(),
  )
  const [nav, setNav] = useState<NavSel>(() =>
    startAtHome ? { kind: 'home' } : { kind: 'root' },
  )
  const [rootOpen, setRootOpen] = useState(true)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<ViewMode>(() =>
    loadPref(VIEW_KEY, ['grid', 'list'], 'grid'),
  )
  const [sort, setSort] = useState<SortMode>(() =>
    loadPref(SORT_KEY, ['name', 'date', 'size'], 'name'),
  )
  const [groupBy, setGroupBy] = useState<GroupMode>(() =>
    loadPref(GROUP_KEY, ['none', 'size'], 'none'),
  )
  const [syncing, setSyncing] = useState(false)
  const [peekEpoch, setPeekEpoch] = useState(0)

  useEffect(() => {
    if (homeKey <= 0 && !startAtHome) return
    setNav({ kind: 'home' })
    setQuery('')
    setRootOpen(true)
  }, [homeKey, startAtHome])

  function refreshLibrary() {
    pruneOlderDuplicateLibraryEntries()
    setLibrary(preferLatestLibraryEntries(loadLibrary()))
    setFolders(loadTemplateFolders())
  }

  useEffect(() => {
    const onChange = () => refreshLibrary()
    window.addEventListener('ramko-library-changed', onChange)
    return () => window.removeEventListener('ramko-library-changed', onChange)
  }, [])

  useEffect(() => {
    const onPeek = () => setPeekEpoch((n) => n + 1)
    window.addEventListener(CLOUD_SERIAL_PEEK_EVENT, onPeek)
    return () => window.removeEventListener(CLOUD_SERIAL_PEEK_EVENT, onPeek)
  }, [])

  useEffect(() => {
    refreshLibrary()
    void refreshLibrarySerialPeeks(preferLatestLibraryEntries(loadLibrary()))
  }, [libraryEpoch])

  useEffect(() => {
    return onFs01Synced(() => {
      refreshLibrary()
    })
  }, [])

  const sizeFolders = useMemo(
    () =>
      [...folders]
        .filter((f) => f.id !== DEFAULT_IMPORTED_FOLDER_ID)
        .sort((a, b) => compareFolderNames(a.name, b.name)),
    [folders],
  )

  const selectedFolder =
    nav.kind === 'folder'
      ? sizeFolders.find((f) => f.id === nav.folderId) ?? null
      : null

  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    let list: LibraryEntry[] = []

    if (nav.kind === 'home') {
      list = []
    } else if (nav.kind === 'root') {
      list = library.filter(
        (e) =>
          e.folderId !== DEFAULT_IMPORTED_FOLDER_ID &&
          sizeFolders.some((f) => entryBelongsInFolder(e, f)),
      )
    } else if (selectedFolder) {
      // Match by id, folder name, OR document size — relay pulls often use a
      // different folderId, and orientation swaps used to leave stale names.
      list = library.filter((e) => entryBelongsInFolder(e, selectedFolder))
    }

    if (needle) {
      list = list.filter((e) => e.name.toLowerCase().includes(needle))
    }

    const sorted = [...list].sort((a, b) => {
      if (sort === 'date') return entryDate(b) - entryDate(a)
      if (sort === 'size') {
        const da = a.versions[0]?.doc
        const db = b.versions[0]?.doc
        const aa = da ? da.size.w * da.size.h : 0
        const ab = db ? db.size.w * db.size.h : 0
        return aa - ab || a.name.localeCompare(b.name)
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    })
    return preferLatestLibraryEntries(sorted)
  }, [library, nav, selectedFolder, query, sort, sizeFolders])

  const grouped = useMemo(() => {
    if (groupBy !== 'size') {
      return [{ key: 'all', label: '', entries: visibleEntries }]
    }
    const map = new Map<string, LibraryEntry[]>()
    for (const entry of visibleEntries) {
      const label = entrySizeLabel(entry)
      const arr = map.get(label) ?? []
      arr.push(entry)
      map.set(label, arr)
    }
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([label, entries]) => ({ key: label, label, entries }))
  }, [visibleEntries, groupBy])

  async function handleRefresh() {
    setSyncing(true)
    try {
      // Pull Controlled/shared masters first so folder counts match the relay
      // (e.g. 4x6-Waymo belongs in 6x4, not a stale portrait copy under 4x6).
      await pullSharedTemplates().catch(() => null)
      if (onSyncFs01) await onSyncFs01()
      else refreshLibrary()
    } finally {
      setSyncing(false)
      refreshLibrary()
    }
  }

  function setViewMode(next: ViewMode) {
    setView(next)
    savePref(VIEW_KEY, next)
  }

  function setSortMode(next: SortMode) {
    setSort(next)
    savePref(SORT_KEY, next)
  }

  function setGroupMode(next: GroupMode) {
    setGroupBy(next)
    savePref(GROUP_KEY, next)
  }

  const crumbFolder = selectedFolder?.name

  return (
    <div className="file-gallery">
      <aside className="file-gallery-tree" aria-label="Folders">
        <button
          type="button"
          className={`file-gallery-tree-item${nav.kind === 'home' ? ' is-active' : ''}`}
          onClick={() => setNav({ kind: 'home' })}
        >
          <span className="file-gallery-tree-icon" aria-hidden>
            {I.home}
          </span>
          <span className="file-gallery-tree-label">Home</span>
        </button>

        <div className="file-gallery-tree-branch">
          <button
            type="button"
            className="file-gallery-tree-twist"
            aria-expanded={rootOpen}
            onClick={() => setRootOpen((v) => !v)}
            title={rootOpen ? 'Collapse' : 'Expand'}
          >
            <span
              className={`file-gallery-tree-chevron${rootOpen ? ' is-open' : ''}`}
              aria-hidden
            >
              {I.chevron}
            </span>
          </button>
          <button
            type="button"
            className={`file-gallery-tree-item file-gallery-tree-item-grow${
              nav.kind === 'root' ? ' is-active' : ''
            }`}
            onClick={() => {
              setRootOpen(true)
              setNav({ kind: 'root' })
            }}
          >
            <span className="file-gallery-tree-icon" aria-hidden>
              {I.folder}
            </span>
            <span className="file-gallery-tree-label">{ROOT_LABEL}</span>
            <span className="file-gallery-tree-count">{sizeFolders.length}</span>
          </button>
        </div>

        {rootOpen && (
          <ul className="file-gallery-tree-children">
            {sizeFolders.map((folder) => {
              const count = library.filter((e) =>
                entryBelongsInFolder(e, folder),
              ).length
              const active =
                nav.kind === 'folder' && nav.folderId === folder.id
              return (
                <li key={folder.id}>
                  <button
                    type="button"
                    className={`file-gallery-tree-item is-child${
                      active ? ' is-active' : ''
                    }`}
                    onClick={() => setNav({ kind: 'folder', folderId: folder.id })}
                  >
                    <span className="file-gallery-tree-icon" aria-hidden>
                      {I.folder}
                    </span>
                    <span className="file-gallery-tree-label">{folder.name}</span>
                    <span className="file-gallery-tree-count">{count}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </aside>

      <div className="file-gallery-main">
        <header className="file-gallery-chrome">
          <nav className="breadcrumbs file-gallery-crumbs" aria-label="Path">
            <button type="button" onClick={() => setNav({ kind: 'home' })}>
              Home
            </button>
            <span className="sep" aria-hidden>
              /
            </span>
            <button
              type="button"
              onClick={() => setNav({ kind: 'root' })}
              aria-current={!crumbFolder ? 'page' : undefined}
            >
              {ROOT_LABEL}
            </button>
            {crumbFolder && (
              <>
                <span className="sep" aria-hidden>
                  /
                </span>
                <span aria-current="page">{crumbFolder}</span>
              </>
            )}
          </nav>

          <div className="file-gallery-toolbar">
            <label className="file-gallery-tool">
              <span className="file-gallery-tool-label">View</span>
              <select
                className="input"
                value={view}
                onChange={(e) => setViewMode(e.target.value as ViewMode)}
                aria-label="View"
              >
                <option value="grid">Icons</option>
                <option value="list">List</option>
              </select>
            </label>
            <label className="file-gallery-tool">
              <span className="file-gallery-tool-label">Group By</span>
              <select
                className="input"
                value={groupBy}
                onChange={(e) => setGroupMode(e.target.value as GroupMode)}
                aria-label="Group by"
              >
                <option value="none">(None)</option>
                <option value="size">Size</option>
              </select>
            </label>
            <label className="file-gallery-tool">
              <span className="file-gallery-tool-label">Sort By</span>
              <select
                className="input"
                value={sort}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Sort by"
              >
                <option value="name">Name</option>
                <option value="date">Date</option>
                <option value="size">Size</option>
              </select>
            </label>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={syncing}
              onClick={() => void handleRefresh()}
              title="Refresh from server + FS01"
            >
              {I.refresh}
              Refresh
            </button>
            <label className="file-gallery-search input-wrap">
              <span className="file-gallery-search-icon" aria-hidden>
                {I.search}
              </span>
              <input
                className="input"
                type="search"
                placeholder="Search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search templates"
              />
            </label>
            {onOpenEditor && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenEditor}
              >
                Canvas
              </button>
            )}
          </div>
        </header>

        <div className="file-gallery-body">
          {nav.kind === 'home' && (
            <div className="empty file-gallery-empty">
              <span className="file-gallery-empty-icon" aria-hidden>
                {I.folder}
              </span>
              <p className="library-empty-lead">Open {ROOT_LABEL}</p>
              <p className="folder-empty-note">
                Choose a size folder on the left to browse label templates.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setNav({ kind: 'root' })}
              >
                Open {ROOT_LABEL}
              </button>
            </div>
          )}

          {nav.kind !== 'home' && visibleEntries.length === 0 && (
            <div className="empty file-gallery-empty">
              <p className="library-empty-lead">
                {query.trim() ? 'No templates match' : 'No templates here'}
              </p>
              <p className="folder-empty-note">
                {query.trim()
                  ? 'Try another search, or clear the box.'
                  : 'Sync FS01 or pick another size folder.'}
              </p>
            </div>
          )}

          {nav.kind !== 'home' &&
            grouped.map((group) => (
              <section key={group.key} className="file-gallery-group">
                {group.label ? (
                  <h3 className="file-gallery-group-title">{group.label}</h3>
                ) : null}
                <div className={`file-gallery-grid is-${view}`}>
                  {group.entries.map((entry) => {
                    const latest = entry.versions[0]
                    const doc = latest?.doc
                    const size = entrySizeLabel(entry)
                    const date = formatCardDate(entry)
                    const active =
                      activeName === entry.name ||
                      (activeTemplateId != null &&
                        entry.id === activeTemplateId)
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`file-gallery-card${active ? ' is-active' : ''}`}
                        disabled={!doc}
                        title={`${entry.name}${date ? ` · ${date}` : ''}`}
                        onClick={() => {
                          if (doc) onPickLibrary(structuredClone(doc), entry)
                        }}
                      >
                        <span className="file-gallery-card-thumb" aria-hidden>
                          <LibraryThumbImg
                            entry={entry}
                            sizeFallback={size}
                            peekEpoch={peekEpoch}
                            liveDoc={
                              activeTemplateId && entry.id === activeTemplateId
                                ? activeThumbDoc
                                : null
                            }
                          />
                        </span>
                        <span className="file-gallery-card-meta">
                          <span className="file-gallery-card-name">
                            {entry.name}
                          </span>
                          <span className="file-gallery-card-date">
                            {date || size}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </section>
            ))}
        </div>
      </div>
    </div>
  )
}
