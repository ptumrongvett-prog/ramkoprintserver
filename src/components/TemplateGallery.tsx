import { useEffect, useMemo, useRef, useState } from 'react'
import type { LabelDocument } from '../types/label'
import {
  formatCustomSizeLabel,
  loadCustomSizePresets,
  normalizeCustomSizeMm,
  removeCustomSizePreset,
  sizeFromInches,
  upsertCustomSizePreset,
  type CustomSizePreset,
} from '../lib/customSizePresets'
import { formatSizeInches } from '../lib/import/btw'
import { thumbDataUri, thumbDataUriAsync } from '../lib/renderThumb'
import {
  CLOUD_SERIAL_PEEK_EVENT,
  peekCloudNext,
} from '../lib/cloudSerials'
import { counterIdForDoc } from '../lib/serial'
import { LABEL_TEMPLATES, buildBlankCustomSize, type LabelTemplate } from '../lib/templates'
import { ContextMenu } from './ContextMenu'
import {
  createTemplateFolder,
  DEFAULT_IMPORTED_FOLDER_ID,
  deleteTemplateFolder,
  isImportedLibraryEntry,
  loadLibrary,
  loadTemplateFolders,
  preferLatestLibraryEntries,
  pruneOlderDuplicateLibraryEntries,
  renameTemplateFolder,
  type LibraryEntry,
  type TemplateFolder,
} from '../lib/templateLibrary'
import { mmToInch } from '../lib/zebraStocks'
import { onFs01Synced } from '../lib/fs01TemplateSync'

type Props = {
  activeName?: string
  /** Open library card — thumb uses the live canvas doc so (S) matches. */
  activeTemplateId?: string | null
  activeThumbDoc?: LabelDocument | null
  onPick: (tpl: LabelTemplate) => void
  onCreateCustom: (doc: LabelDocument) => void
  /** Open a saved library template (including imported BarTender packs). */
  onPickLibrary?: (doc: LabelDocument, entry: LibraryEntry) => void
  /** Create a blank label inside a size folder (e.g. 2x1). */
  onNewLabelInFolder?: (folder: TemplateFolder) => void
  /** One-click path: pick Bartender1.zip (or similar) → save as Ramko templates. */
  onImportBartenderZip?: (file: File, folder?: TemplateFolder) => void
  /** Force the bundled shop pack back in after templates/folders were deleted. */
  onReloadDefaultPack?: () => Promise<void> | void
  /** Scan \\FS01\…\templates via the host bridge into this library. */
  onSyncFs01?: () => Promise<void> | void
  importBusy?: boolean
  /** Bumped after background seed/import so the panel re-reads localStorage. */
  libraryEpoch?: number
  /**
   * `folders` (default for Build): size folders only — quiet left rail.
   * `full`: stock templates + custom size builder (legacy dense layout).
   */
  variant?: 'folders' | 'full'
}

type Unit = 'in' | 'mm'

type View = 'list' | 'grid'

const VIEW_KEY = 'ramko-track-library-view-v1'

function loadView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'
  } catch {
    return 'list'
  }
}

function zipFromDrop(e: React.DragEvent): File | null {
  const files = [...(e.dataTransfer?.files ?? [])]
  return files.find((file) => /\.zip$/i.test(file.name)) ?? null
}

function dragHasFile(e: React.DragEvent): boolean {
  return [...(e.dataTransfer?.items ?? [])].some((item) => item.kind === 'file')
}

/** Compact geometric icons, same 16×16 currentColor set as DesignRibbon. */
const I = {
  folder: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M1.5 3.5A1.5 1.5 0 0 1 3 2h3.1l1.4 1.5H13A1.5 1.5 0 0 1 14.5 5v6A1.5 1.5 0 0 1 13 12.5H3A1.5 1.5 0 0 1 1.5 11z" />
    </svg>
  ),
  chevron: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M6 3.5 10.5 8 6 12.5 4.9 11.4 8.3 8 4.9 4.6z" />
    </svg>
  ),
  kebab: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M8 2.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm0 4a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm0 4a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z" />
    </svg>
  ),
  upload: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M8 1.5 12 5.5h-2.5v4h-3v-4H4zM2.5 11h11v3.5h-11z" />
    </svg>
  ),
  refresh: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M8 2.5A5.5 5.5 0 1 0 13.5 8h-1.6A3.9 3.9 0 1 1 8 4.1V6l3-2.5L8 1z" />
    </svg>
  ),
  search: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M7 1.5a5.5 5.5 0 0 1 4.3 8.9l3.1 3.2-1.1 1.1-3.2-3.1A5.5 5.5 0 1 1 7 1.5zm0 1.6a3.9 3.9 0 1 0 0 7.8 3.9 3.9 0 0 0 0-7.8z" />
    </svg>
  ),
  rename: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M11.4 1.6 14.4 4.6 6 13H3v-3zM2 14.2h12v1.3H2z" />
    </svg>
  ),
  trash: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M6 1.5h4l.6 1.2H14v1.5H2V2.7h3.4zM3.3 5.5h9.4l-.7 9H4z" />
    </svg>
  ),
  list: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M1.5 2.5h4v4h-4zm5.5.75h8v2.5h-8zM1.5 9.5h4v4h-4zm5.5.75h8v2.5h-8z" />
    </svg>
  ),
  grid: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="M1.5 1.5h6v6h-6zm7 0h6v6h-6zm-7 7h6v6h-6zm7 0h6v6h-6z" />
    </svg>
  ),
  close: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path fill="currentColor" d="m4.4 3.3 3.6 3.6 3.6-3.6 1.1 1.1L9.1 8l3.6 3.6-1.1 1.1L8 9.1l-3.6 3.6-1.1-1.1L6.9 8 3.3 4.4z" />
    </svg>
  ),
}

type SizeGroup = {
  key: string
  label: string
  area: number
  entries: LibraryEntry[]
}

/** Async (bwip) thumbs win; sync stylized is only the first paint. */
const thumbCache = new Map<string, string>()

/** Pull cloud “next” for every library template so thumbs in all size folders match canvas. */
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

export function LibraryThumbImg({
  entry,
  sizeFallback,
  peekEpoch = 0,
  liveDoc = null,
}: {
  entry: LibraryEntry
  sizeFallback: string
  /** Bumped when any cloud serial peek changes — redraws every size folder. */
  peekEpoch?: number
  /** When this card is open on the canvas, paint from the live doc (not a stale v1). */
  liveDoc?: LabelDocument | null
}) {
  const latest = entry.versions[0]
  const doc = liveDoc ?? latest?.doc
  const counterId = doc ? counterIdForDoc(doc) : null
  const nextSerial =
    (counterId ? peekCloudNext(counterId) : null) ?? doc?.serial?.start ?? ''
  // Bust cache when cloud/next serial advances so (S) matches the open canvas.
  const key = latest
    ? `${entry.id}:${liveDoc ? 'live' : latest.version}:${nextSerial}:${peekEpoch}`
    : ''
  const [uri, setUri] = useState<string | null>(() =>
    key ? (thumbCache.get(key) ?? null) : null,
  )

  useEffect(() => {
    if (!doc || !key) {
      setUri(null)
      return
    }
    const cached = thumbCache.get(key)
    if (cached) {
      setUri(cached)
      return
    }
    try {
      setUri(thumbDataUri(doc))
    } catch {
      setUri(null)
    }
    let alive = true
    void thumbDataUriAsync(doc)
      .then((asyncUri) => {
        thumbCache.set(key, asyncUri)
        if (alive) setUri(asyncUri)
      })
      .catch(() => {
        /* keep sync preview */
      })
    return () => {
      alive = false
    }
    // `doc` is implied by `key` (id + version/live + next serial).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!uri) {
    return <span className="imported-size-badge">{sizeFallback}</span>
  }
  return <img src={uri} alt="" loading="lazy" />
}

function entrySizeKey(entry: LibraryEntry): string {
  const doc = entry.versions[0]?.doc
  if (!doc) return 'unknown'
  return `${doc.size.w.toFixed(2)}x${doc.size.h.toFixed(2)}`
}

function entrySizeLabel(entry: LibraryEntry): string {
  const doc = entry.versions[0]?.doc
  if (!doc) return 'Unknown size'
  return formatSizeInches(doc.size.w, doc.size.h)
}

/** Sort left-rail folders like the shop share: 1x0.5, 1x1, 2x1… then other names. */
function compareFolderNames(a: string, b: string): number {
  const parse = (name: string) => {
    const m = name
      .trim()
      .match(/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i)
    if (!m) return null
    return { w: Number(m[1]), h: Number(m[2]), area: Number(m[1]) * Number(m[2]) }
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

function groupImportedBySize(entries: LibraryEntry[]): SizeGroup[] {
  const map = new Map<string, SizeGroup>()
  for (const entry of entries) {
    const doc = entry.versions[0]?.doc
    const key = entrySizeKey(entry)
    const label = entrySizeLabel(entry)
    const area = doc ? doc.size.w * doc.size.h : Number.POSITIVE_INFINITY
    let group = map.get(key)
    if (!group) {
      group = { key, label, area, entries: [] }
      map.set(key, group)
    }
    group.entries.push(entry)
  }
  for (const g of map.values()) {
    g.entries.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    )
  }
  return [...map.values()].sort((a, b) => a.area - b.area || a.label.localeCompare(b.label))
}

type StockCard = {
  id: string
  name: string
  blurb: string
  sizeLabel: string
  area: number
  kind: 'design' | 'pack-blank'
  tpl?: LabelTemplate
  blank?: { w: number; h: number }
}

/** Unique label sizes from imported zip packs (doc.size = zip/file contents). */
function packSizesFromLibrary(library: LibraryEntry[]): {
  key: string
  label: string
  w: number
  h: number
  area: number
}[] {
  const map = new Map<
    string,
    { key: string; label: string; w: number; h: number; area: number }
  >()
  for (const entry of library) {
    if (!isImportedLibraryEntry(entry)) continue
    const doc = entry.versions[0]?.doc
    if (!doc) continue
    const key = `${doc.size.w.toFixed(2)}x${doc.size.h.toFixed(2)}`
    if (map.has(key)) continue
    map.set(key, {
      key,
      label: formatSizeInches(doc.size.w, doc.size.h),
      w: doc.size.w,
      h: doc.size.h,
      area: doc.size.w * doc.size.h,
    })
  }
  return [...map.values()].sort((a, b) => a.area - b.area || a.label.localeCompare(b.label))
}

/** Templates shown per size before "Show all" — a 29-label pack must stay scannable. */
const STOCK_PREVIEW_PER_SIZE = 4
const BUILTIN_STOCK_KEY = 'ramko-track-show-builtin-stock-v1'

function loadShowBuiltInStock(): boolean {
  try {
    const raw = localStorage.getItem(BUILTIN_STOCK_KEY)
    // Default ON so stock blanks are open at launch; user can Hide.
    if (raw === null) return true
    return raw === '1'
  } catch {
    return true
  }
}

function saveShowBuiltInStock(open: boolean) {
  try {
    localStorage.setItem(BUILTIN_STOCK_KEY, open ? '1' : '0')
  } catch {
    /* ignore */
  }
}

function stockCardsFromTemplates(): StockCard[] {
  return LABEL_TEMPLATES.map((tpl) => {
    const doc = tpl.build()
    return {
      id: tpl.id,
      name: tpl.name,
      blurb: tpl.blurb,
      sizeLabel: formatSizeInches(doc.size.w, doc.size.h),
      area: doc.size.w * doc.size.h,
      kind: 'design' as const,
      tpl,
    }
  }).sort((a, b) => a.area - b.area || a.name.localeCompare(b.name))
}

export function TemplateGallery({
  activeName,
  activeTemplateId = null,
  activeThumbDoc = null,
  onPick,
  onCreateCustom,
  onPickLibrary,
  onNewLabelInFolder,
  onImportBartenderZip,
  onReloadDefaultPack,
  onSyncFs01,
  importBusy = false,
  libraryEpoch = 0,
  variant = 'folders',
}: Props) {
  const foldersOnly = variant === 'folders'
  const [unit, setUnit] = useState<Unit>('in')
  const [w, setW] = useState(4)
  const [h, setH] = useState(2)
  const [name, setName] = useState('')
  const [remember, setRemember] = useState(true)
  const [presets, setPresets] = useState<CustomSizePreset[]>(() =>
    loadCustomSizePresets(),
  )
  const [library, setLibrary] = useState<LibraryEntry[]>(() => loadLibrary())
  const [folders, setFolders] = useState<TemplateFolder[]>(() => loadTemplateFolders())
  const [error, setError] = useState('')
  const [folderName, setFolderName] = useState('')
  const [creatingFolder, setCreatingFolder] = useState(false)
  /** Folder errors show next to the folder controls, not under Custom size. */
  const [folderError, setFolderError] = useState('')
  const [folderMenu, setFolderMenu] = useState<{ folder: TemplateFolder; x: number; y: number } | null>(null)
  /** Folder receiving the current import, so its body can show skeleton rows. */
  const [busyFolderId, setBusyFolderId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>(() => loadView())
  /** Folder id currently under a dragged file, or 'library' for the card itself. */
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    () => new Set(),
  )
  const [folderSizeFilters, setFolderSizeFilters] = useState<Record<string, string>>({})
  const [stockSizeFilter, setStockSizeFilter] = useState('all')
  /** Pack sizes whose full template list the user asked for. */
  const [expandedStockSizes, setExpandedStockSizes] = useState<Set<string>>(new Set())
  /** Default templates under the shop pack — hidden unless the user opens them. */
  const [showBuiltInStock, setShowBuiltInStock] = useState(loadShowBuiltInStock)
  /** True while the bundled shop pack is being pulled back into the library. */
  const [reloadingPack, setReloadingPack] = useState(false)
  const [syncingFs01, setSyncingFs01] = useState(false)
  /** Forces every size-folder thumb to re-read cloud serial peeks. */
  const [peekEpoch, setPeekEpoch] = useState(0)
  const zipInputRef = useRef<HTMLInputElement>(null)

  function refreshLibrary() {
    pruneOlderDuplicateLibraryEntries()
    thumbCache.clear()
    setLibrary(preferLatestLibraryEntries(loadLibrary()))
    setFolders(loadTemplateFolders())
  }

  useEffect(() => {
    const onChange = () => refreshLibrary()
    window.addEventListener('ramko-library-changed', onChange)
    return () => window.removeEventListener('ramko-library-changed', onChange)
  }, [])

  useEffect(() => {
    const onPeek = () => {
      thumbCache.clear()
      setPeekEpoch((n) => n + 1)
    }
    window.addEventListener(CLOUD_SERIAL_PEEK_EVENT, onPeek)
    return () => window.removeEventListener(CLOUD_SERIAL_PEEK_EVENT, onPeek)
  }, [])

  useEffect(() => {
    refreshLibrary()
    // Keep loaded pack folders collapsed — user opens the ones they need.
    const entries = preferLatestLibraryEntries(loadLibrary())
    void refreshLibrarySerialPeeks(entries)
  }, [libraryEpoch])

  // After FS01 sync, open size folders that have share templates (e.g. 2x1).
  useEffect(() => {
    return onFs01Synced((folderNames) => {
      refreshLibrary()
      const want = new Set(folderNames.map((n) => n.toLowerCase()))
      setExpandedFolders((current) => {
        const next = new Set(current)
        for (const folder of loadTemplateFolders()) {
          if (want.has(folder.name.toLowerCase())) next.add(folder.id)
        }
        return next
      })
    })
  }, [])

  useEffect(() => {
    if (importBusy) return
    setBusyFolderId(null)
    refreshLibrary()
  }, [importBusy])

  function sizeMm(): { w: number; h: number } | null {
    const wn = Number(w)
    const hn = Number(h)
    if (!Number.isFinite(wn) || !Number.isFinite(hn) || wn <= 0 || hn <= 0) {
      return null
    }
    return unit === 'in'
      ? sizeFromInches(wn, hn)
      : normalizeCustomSizeMm(wn, hn)
  }

  function createCustom() {
    const size = sizeMm()
    if (!size) {
      setError('Enter a valid width and height greater than 0.')
      return
    }
    if (size.w > 600 || size.h > 600) {
      setError('Max size is 600 mm on each side.')
      return
    }
    setError('')
    const label = name.trim()
    if (remember) {
      const preset = upsertCustomSizePreset({
        name: label,
        wMm: size.w,
        hMm: size.h,
      })
      setPresets(loadCustomSizePresets())
      onCreateCustom(buildBlankCustomSize(preset.wMm, preset.hMm, preset.name))
      return
    }
    onCreateCustom(buildBlankCustomSize(size.w, size.h, label || undefined))
  }

  function applyPreset(p: CustomSizePreset) {
    onCreateCustom(buildBlankCustomSize(p.wMm, p.hMm, p.name))
  }

  function deletePreset(id: string) {
    removeCustomSizePreset(id)
    setPresets(loadCustomSizePresets())
  }

  function switchUnit(next: Unit) {
    if (next === unit) return
    const size = sizeMm()
    if (size) {
      if (next === 'in') {
        setW(mmToInch(size.w))
        setH(mmToInch(size.h))
      } else {
        setW(size.w)
        setH(size.h)
      }
    }
    setUnit(next)
  }

  const preview = sizeMm()
  const sortedFolders = useMemo(
    () =>
      [...folders].sort((a, b) => {
        if (a.id === DEFAULT_IMPORTED_FOLDER_ID) return 1
        if (b.id === DEFAULT_IMPORTED_FOLDER_ID) return -1
        return compareFolderNames(a.name, b.name)
      }),
    [folders],
  )
  const otherSaved = library.filter((e) => !e.folderId && !isImportedLibraryEntry(e))
  const designStockCards = useMemo(() => stockCardsFromTemplates(), [])
  const packBlankSizes = useMemo(() => packSizesFromLibrary(library), [library])
  const builtInStockCards = useMemo((): StockCard[] => {
    const designIds = new Set(designStockCards.map((c) => c.sizeLabel))
    const blanks: StockCard[] = packBlankSizes
      .filter((s) => !designIds.has(s.label))
      .map((s) => ({
        id: `pack-blank-${s.key}`,
        name: `Blank ${s.label}`,
        blurb: 'Size from imported pack',
        sizeLabel: s.label,
        area: s.area,
        kind: 'pack-blank' as const,
        blank: { w: s.w, h: s.h },
      }))
    return [...designStockCards, ...blanks].sort(
      (a, b) => a.area - b.area || a.name.localeCompare(b.name),
    )
  }, [designStockCards, packBlankSizes])
  /**
   * Imported packs drive Stock: their real labels, grouped by the size read
   * from each file's contents. Built-in blanks move under them, and come back
   * as the whole list when nothing is imported.
   */
  const packStockGroups = useMemo(
    () =>
      groupImportedBySize(
        library.filter(
          (entry) => isImportedLibraryEntry(entry) && Boolean(entry.versions[0]?.doc),
        ),
      ),
    [library],
  )
  const packDrivesStock = packStockGroups.length > 0
  const stockSizeChips = useMemo(() => {
    if (packDrivesStock) {
      return packStockGroups.map((group) => ({
        key: group.key,
        label: group.label,
        count: group.entries.length,
      }))
    }
    const map = new Map<string, { key: string; label: string; area: number; count: number }>()
    for (const card of builtInStockCards) {
      const existing = map.get(card.sizeLabel)
      if (existing) existing.count++
      else {
        map.set(card.sizeLabel, {
          key: card.sizeLabel,
          label: card.sizeLabel,
          area: card.area,
          count: 1,
        })
      }
    }
    return [...map.values()]
      .sort((a, b) => a.area - b.area || a.label.localeCompare(b.label))
      .map(({ key, label, count }) => ({ key, label, count }))
  }, [packDrivesStock, packStockGroups, builtInStockCards])
  /** Pack chips key on w×h; built-in cards key on the printed size label. */
  const activeSizeLabel =
    stockSizeFilter === 'all'
      ? null
      : packDrivesStock
        ? (packStockGroups.find((g) => g.key === stockSizeFilter)?.label ?? null)
        : stockSizeFilter
  const visibleStockCards = activeSizeLabel
    ? builtInStockCards.filter((c) => c.sizeLabel === activeSizeLabel)
    : builtInStockCards
  const visiblePackGroups =
    stockSizeFilter === 'all'
      ? packStockGroups
      : packStockGroups.filter((group) => group.key === stockSizeFilter)

  useEffect(() => {
    if (stockSizeFilter === 'all') return
    if (!stockSizeChips.some((c) => c.key === stockSizeFilter)) {
      setStockSizeFilter('all')
    }
  }, [stockSizeFilter, stockSizeChips])

  const needle = query.trim().toLowerCase()
  const searching = needle.length > 0
  const matchCount = searching
    ? library.filter(
        (entry) => Boolean(entry.folderId) && entry.name.toLowerCase().includes(needle),
      ).length
    : 0
  /** Nothing imported and no folders of the user's own — show the empty state. */
  const showLibraryEmpty =
    folders.length <= 1 &&
    !library.some((entry) => Boolean(entry.folderId)) &&
    !importBusy
  const showLibrary = Boolean(onPickLibrary)
  const showImportCta = Boolean(onImportBartenderZip)

  /**
   * Single path for every import affordance (CTA, row menu, empty state, drop).
   * Dropping onto a folder (or Import here) keeps that folder.
   * The main CTA / library drop lets the app mirror zip size folders (1x0.5, 4x2…).
   */
  function importZip(file: File, folder?: TemplateFolder) {
    if (!onImportBartenderZip) return
    setFolderError('')
    setBusyFolderId(folder?.id ?? null)
    if (folder) {
      setExpandedFolders((current) => new Set(current).add(folder.id))
    }
    setFolderMenu(null)
    setDropTarget(null)
    onImportBartenderZip(file, folder)
  }

  function importFromInput(input: HTMLInputElement, folder?: TemplateFolder) {
    const file = input.files?.[0]
    input.value = ''
    if (file) importZip(file, folder)
  }

  function dropZip(e: React.DragEvent, folder?: TemplateFolder) {
    e.preventDefault()
    e.stopPropagation()
    setDropTarget(null)
    if (importBusy) return
    const file = zipFromDrop(e)
    if (!file) {
      setFolderError('Drop a .zip label pack to import it.')
      return
    }
    importZip(file, folder)
  }

  function armDropTarget(e: React.DragEvent, id: string) {
    if (importBusy || !dragHasFile(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    setDropTarget(id)
  }

  function changeView(next: View) {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      /* private mode — the toggle still works for this session */
    }
  }

  function closeFolderCreate() {
    setCreatingFolder(false)
    setFolderName('')
    setFolderError('')
  }

  function addFolder() {
    try {
      const folder = createTemplateFolder(folderName)
      setFolders(loadTemplateFolders())
      setExpandedFolders((current) => new Set(current).add(folder.id))
      closeFolderCreate()
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Could not create folder')
    }
  }

  function renameFolder(folder: TemplateFolder) {
    const name = window.prompt('Rename template folder', folder.name)
    if (!name) return
    try {
      renameTemplateFolder(folder.id, name)
      refreshLibrary()
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Could not rename folder')
    }
  }

  function removeFolder(folder: TemplateFolder) {
    const count = library.filter((entry) => entry.folderId === folder.id).length
    if (
      !window.confirm(
        `Delete “${folder.name}” and its ${count} template${count === 1 ? '' : 's'}? This only removes this browser's library copies.`,
      )
    ) {
      return
    }
    try {
      deleteTemplateFolder(folder.id)
      refreshLibrary()
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Could not delete folder')
    }
  }

  function stockCardGrid(cards: StockCard[]) {
    return (
      <div className="template-grid">
        {cards.map((card) => {
          const active =
            card.kind === 'design'
              ? activeName === card.tpl?.name
              : activeName === card.name
          return (
            <button
              key={card.id}
              type="button"
              className={`template-card${active ? ' is-active' : ''}`}
              onClick={() => {
                if (card.kind === 'design' && card.tpl) onPick(card.tpl)
                else if (card.blank) {
                  onCreateCustom(
                    buildBlankCustomSize(card.blank.w, card.blank.h, card.name),
                  )
                }
              }}
            >
              <span className="template-card-size">{card.sizeLabel}</span>
              <span className="template-card-name">{card.name}</span>
              <span className="template-card-blurb">{card.blurb}</span>
            </button>
          )
        })}
      </div>
    )
  }

  function toggleFolder(id: string) {
    setExpandedFolders((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <section className={`templates${foldersOnly ? ' templates-folders' : ''}`}>
      {showLibrary && (
        <div className={`template-library card${dropTarget === 'library' ? ' is-drop-target' : ''}`}
          onDragEnter={(e) => armDropTarget(e, 'library')}
          onDragOver={(e) => armDropTarget(e, 'library')}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null) }}
          onDrop={(e) => dropZip(e)}>
          <div className="template-library-head card-head">
            <h2>{foldersOnly ? 'Label sizes' : 'Template library'}</h2>
            {!foldersOnly && onReloadDefaultPack && (
              <button type="button" className="btn btn-subtle btn-sm" disabled={reloadingPack}
                title="Re-import the bundled shop pack (Bartender1.zip) — brings back deleted size folders and templates"
                onClick={async () => {
                  setReloadingPack(true)
                  try {
                    await onReloadDefaultPack()
                    refreshLibrary()
                  } finally {
                    setReloadingPack(false)
                  }
                }}>
                {reloadingPack && <span className="spinner spinner-inline" aria-hidden />}
                {reloadingPack ? 'Reloading…' : 'Reload shop pack'}
              </button>
            )}
            {onSyncFs01 && (
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                disabled={syncingFs01}
                title="Read \\FS01\production\RamkoPrintServer\templates — show every size folder and .ramko.json"
                onClick={async () => {
                  setSyncingFs01(true)
                  try {
                    await onSyncFs01()
                    refreshLibrary()
                  } finally {
                    setSyncingFs01(false)
                  }
                }}
              >
                {syncingFs01 && <span className="spinner spinner-inline" aria-hidden />}
                {syncingFs01 ? 'FS01…' : 'Sync FS01'}
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={refreshLibrary}
              aria-label="Reload the library from this browser" title="Reload the library from this browser">
              {I.refresh}
            </button>
          </div>
          <div className="card-body">
          {!foldersOnly && (
          <p className="hint library-lead">
            Imported label packs, saved in this browser. Drop a zip anywhere here to import it.
          </p>
          )}
          {foldersOnly && (
            <p className="hint library-lead library-lead-quiet">
              Only \\FS01\production\RamkoPrintServer\templates · Sync FS01 to
              refresh
            </p>
          )}
          {showImportCta && !foldersOnly && (
            <label className={`btn btn-primary imported-zip-cta${importBusy ? ' is-disabled' : ''}`}
              title="Choose a label pack zip. Size folders inside the zip (1x0.5, 4x2…) become library folders.">
              {importBusy && <span className="spinner spinner-inline" aria-hidden />}
              {importBusy ? 'Importing label pack…' : 'Import into a folder'}
              <input ref={zipInputRef} type="file" accept=".zip,application/zip,application/x-zip-compressed"
                hidden disabled={importBusy}
                onChange={(e) => importFromInput(e.target)} />
            </label>
          )}
          {!showLibraryEmpty && <div className="input-wrap library-search">
            <span className="affix" aria-hidden>{I.search}</span>
            <input className="input" type="search" value={query} placeholder="Search"
              aria-label="Search templates by name"
              onChange={(e) => setQuery(e.target.value)} />
            {query && <button type="button" className="btn btn-ghost btn-sm btn-icon library-search-clear"
              aria-label="Clear search" onClick={() => setQuery('')}>{I.close}</button>}
          </div>}
          {foldersOnly && creatingFolder && (
            <div className="folder-create-row">
              <input className="input" value={folderName} placeholder="Folder name" autoFocus
                onChange={(e) => setFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addFolder()
                  if (e.key === 'Escape') closeFolderCreate()
                }} />
              <div className="folder-create-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={closeFolderCreate}>Cancel</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={addFolder}>Create</button>
              </div>
            </div>
          )}
          {!foldersOnly && (
          <div className="library-toolbar">
            {creatingFolder ? (
              <div className="folder-create-row">
                <input className="input" value={folderName} placeholder="Folder name" autoFocus
                  onChange={(e) => setFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addFolder()
                    if (e.key === 'Escape') closeFolderCreate()
                  }} />
                <div className="folder-create-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={closeFolderCreate}>Cancel</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={addFolder}>Create</button>
                </div>
              </div>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm folder-create-toggle"
                onClick={() => setCreatingFolder(true)}>+ New folder</button>
            )}
            {!showLibraryEmpty && <div className="segmented library-view-toggle" role="group" aria-label="Template layout">
              <button type="button" aria-pressed={view === 'list'} aria-label="List view" title="List view"
                onClick={() => changeView('list')}>{I.list}</button>
              <button type="button" aria-pressed={view === 'grid'} aria-label="Grid view" title="Grid view"
                onClick={() => changeView('grid')}>{I.grid}</button>
            </div>}
          </div>
          )}
          {folderError && <p className="hint warn-hint">{folderError}</p>}

          {showLibraryEmpty ? <div className="empty library-empty">
            <span className="library-empty-icon" aria-hidden>{I.folder}</span>
            <p className="library-empty-lead">No label packs yet</p>
            <p className="folder-empty-note">The default shop pack loads automatically. You can also import another zip here.</p>
          </div> : <div className="folder-list">
            {searching && <p className="hint library-result-count">
              {matchCount} match{matchCount === 1 ? '' : 'es'} for “{query.trim()}”
            </p>}
            {searching && matchCount === 0 && <div className="empty library-empty">
              <p className="library-empty-lead">No templates match</p>
              <p className="folder-empty-note">Try part of a label name, or clear the search.</p>
            </div>}
            {sortedFolders.map((folder) => {
              const all = preferLatestLibraryEntries(
                library.filter((entry) => entry.folderId === folder.id),
              )
              // Hide the empty catch-all "Imported packs" shell — size folders carry the pack.
              if (
                folder.id === DEFAULT_IMPORTED_FOLDER_ID &&
                all.length === 0 &&
                !searching
              ) {
                return null
              }
              const folderHit = folder.name.toLowerCase().includes(needle)
              const entries = searching && !folderHit
                ? all.filter((entry) => entry.name.toLowerCase().includes(needle))
                : all
              if (searching && !entries.length) return null
              // Build rail: one flat list under the size folder (folder name is the size).
              // Full gallery: sub-group when actual document sizes differ (e.g. 1.8×1 vs 2×1).
              const groups = foldersOnly
                ? [{
                    key: 'all',
                    label: folder.name,
                    area: 0,
                    entries: [...entries].sort((a, b) =>
                      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
                    ),
                  }]
                : groupImportedBySize(entries)
              const filter = folderSizeFilters[folder.id] ?? 'all'
              const visible = filter === 'all' ? groups : groups.filter((group) => group.key === filter)
              const expanded = searching || expandedFolders.has(folder.id)
              return <section key={folder.id} className={`template-folder${dropTarget === folder.id ? ' is-drop-target' : ''}`}
                onDragEnter={(e) => armDropTarget(e, folder.id)}
                onDragOver={(e) => armDropTarget(e, folder.id)}
                onDrop={(e) => dropZip(e, folder)}>
                <header className={`template-folder-head${expanded ? ' is-expanded' : ''}`}>
                  <button type="button" className="template-folder-toggle" onClick={() => toggleFolder(folder.id)}
                    aria-expanded={expanded} disabled={searching}>
                    <span className="folder-chevron" aria-hidden>{I.chevron}</span>
                    <span className="folder-title">{folder.name}</span>
                    <span className="imported-count-badge">{entries.length}</span>
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm btn-icon folder-menu-btn"
                    aria-label={`Actions for ${folder.name}`} aria-haspopup="menu"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect()
                      setFolderMenu({ folder, x: r.right - 200, y: r.bottom + 4 })
                    }}>{I.kebab}</button>
                </header>
                {expanded && <div className="template-folder-body">
                  {!foldersOnly && groups.length > 1 && <div className="imported-size-filters" role="toolbar" aria-label={`Filter ${folder.name} by label size`}>
                    <button type="button" className={`imported-size-chip${filter === 'all' ? ' is-active' : ''}`} onClick={() => setFolderSizeFilters((state) => ({ ...state, [folder.id]: 'all' }))}>All</button>
                    {groups.map((group) => <button key={group.key} type="button" className={`imported-size-chip${filter === group.key ? ' is-active' : ''}`}
                      onClick={() => setFolderSizeFilters((state) => ({ ...state, [folder.id]: group.key }))}>{group.label}<span className="imported-size-chip-count">{group.entries.length}</span></button>)}
                  </div>}
                  {visible.map((group) => <section key={group.key} className="imported-size-section">
                    {!foldersOnly && groups.length > 1 && (
                      <header className="imported-size-section-head"><h3 className="imported-size-section-title">{group.label}</h3><span className="imported-size-section-count">{group.entries.length} template{group.entries.length === 1 ? '' : 's'}</span></header>
                    )}
                    <div className={`imported-template-grid is-${foldersOnly ? 'list' : view}`}>{group.entries.map((entry) => {
                      const latest = entry.versions[0]; const doc = latest?.doc; const size = entrySizeLabel(entry)
                      return <button key={entry.id} type="button" className={`imported-template-card${activeName === entry.name ? ' is-active' : ''}`} disabled={!doc || !onPickLibrary}
                        title={`${entry.name} · ${size}`}
                        onClick={() => { if (doc && onPickLibrary) onPickLibrary(structuredClone(doc), entry) }}>
                        <span className="imported-template-thumb" aria-hidden>
                          <LibraryThumbImg
                            entry={entry}
                            sizeFallback={size}
                            peekEpoch={peekEpoch}
                            liveDoc={
                              activeTemplateId &&
                              entry.id === activeTemplateId
                                ? activeThumbDoc
                                : null
                            }
                          />
                        </span>
                        <span className="imported-template-meta"><span className="imported-template-name">{entry.name}</span><span className="imported-template-blurb">{size} · v{latest?.version ?? 1}</span></span>
                      </button>
                    })}</div>
                  </section>)}
                  {busyFolderId === folder.id && importBusy && <div className="folder-loading" aria-live="polite">
                    <span className="sr-only">Importing label pack…</span>
                    {[0, 1, 2].map((i) => <span key={i} className="skeleton folder-loading-row" aria-hidden />)}
                  </div>}
                  {!entries.length && !(busyFolderId === folder.id && importBusy) && <div className="empty folder-empty">
                    <p className="folder-empty-lead">Empty folder</p>
                    {showImportCta
                      ? <label className={`btn btn-secondary btn-sm${importBusy ? ' is-disabled' : ''}`}>
                        {I.upload} Import a label pack
                        <input type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden disabled={importBusy}
                          onChange={(e) => importFromInput(e.target, folder)} />
                      </label>
                      : <p className="folder-empty-note">Import a label pack to add templates.</p>}
                  </div>}
                </div>}
              </section>
            })}
          </div>}
          </div>
          {folderMenu && <ContextMenu x={folderMenu.x} y={folderMenu.y} onClose={() => setFolderMenu(null)}>
            <div className="cm-title">{folderMenu.folder.name}</div>
            <div className="cm-note">
              {new Date(folderMenu.folder.createdAt).getTime() > 0
                ? `Added ${new Date(folderMenu.folder.createdAt).toLocaleDateString()}`
                : 'Default folder'}
            </div>
            {onNewLabelInFolder && (
              <button
                type="button"
                className="cm-item cm-item-icon cm-item-strong"
                onClick={() => {
                  const f = folderMenu.folder
                  setFolderMenu(null)
                  onNewLabelInFolder(f)
                }}
              >
                + New blank label…
              </button>
            )}
            {foldersOnly && (
              <button
                type="button"
                className="cm-item cm-item-icon"
                onClick={() => {
                  setFolderMenu(null)
                  setCreatingFolder(true)
                }}
              >
                + New folder…
              </button>
            )}
            {showImportCta && <label className={`cm-item cm-item-icon${importBusy ? ' is-disabled' : ''}`}>
              {I.upload} Import here
              <input type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden disabled={importBusy}
                onChange={(e) => importFromInput(e.target, folderMenu.folder)} />
            </label>}
            <button type="button" className="cm-item cm-item-icon"
              onClick={() => { const f = folderMenu.folder; setFolderMenu(null); renameFolder(f) }}>
              {I.rename} Rename…
            </button>
            {folderMenu.folder.id !== DEFAULT_IMPORTED_FOLDER_ID && <button type="button" className="cm-item cm-item-icon danger"
              onClick={() => { const f = folderMenu.folder; setFolderMenu(null); removeFolder(f) }}>
              {I.trash} Delete folder…
            </button>}
          </ContextMenu>}
        </div>
      )}

      {!foldersOnly && (<>
      <h2>{packDrivesStock ? 'Shop templates' : 'Stock templates'}</h2>
      <p className="hint">
        {packDrivesStock
          ? 'Loaded pack sizes stay closed until you open one. Default stock is open below.'
          : 'Sizes come from each layout’s document. Custom size builder is below.'}
      </p>
      {stockSizeChips.length > 1 && (
        <div
          className="imported-size-filters"
          role="toolbar"
          aria-label="Filter stock templates by size"
        >
          <button
            type="button"
            className={`imported-size-chip${stockSizeFilter === 'all' ? ' is-active' : ''}`}
            onClick={() => setStockSizeFilter('all')}
          >
            All
          </button>
          {stockSizeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className={`imported-size-chip${stockSizeFilter === chip.key ? ' is-active' : ''}`}
              onClick={() => setStockSizeFilter(chip.key)}
            >
              {chip.label}
              <span className="imported-size-chip-count">{chip.count}</span>
            </button>
          ))}
        </div>
      )}
      {packDrivesStock && (
        <div className="stock-pack-groups">
          {visiblePackGroups.map((group) => {
            // Never auto-open loaded pack sizes — only when the user hits the dropdown.
            const isOpen = expandedStockSizes.has(group.key)
            const shown = !isOpen
              ? []
              : group.entries.length > STOCK_PREVIEW_PER_SIZE &&
                  !expandedStockSizes.has(`${group.key}::all`)
                ? group.entries.slice(0, STOCK_PREVIEW_PER_SIZE)
                : group.entries
            return (
              <section
                key={group.key}
                className={`imported-size-section${isOpen ? ' is-open' : ' is-collapsed'}`}
              >
                <button
                  type="button"
                  className="imported-size-section-head stock-size-fold"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setExpandedStockSizes((current) => {
                      const next = new Set(current)
                      if (next.has(group.key)) {
                        next.delete(group.key)
                        next.delete(`${group.key}::all`)
                      } else {
                        next.add(group.key)
                      }
                      return next
                    })
                  }
                >
                  <span className="folder-chevron" aria-hidden>
                    {I.chevron}
                  </span>
                  <h3 className="imported-size-section-title">{group.label}</h3>
                  <span className="imported-size-section-count">
                    {group.entries.length}
                  </span>
                </button>
                {isOpen && (
                  <>
                    <div className="imported-template-grid is-list">
                      {shown.map((entry) => {
                        const doc = entry.versions[0]?.doc
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            className={`imported-template-card${activeName === entry.name ? ' is-active' : ''}`}
                            title={`${entry.name} · ${group.label}`}
                            onClick={() => {
                              if (!doc) return
                              if (onPickLibrary)
                                onPickLibrary(structuredClone(doc), entry)
                              else onCreateCustom(structuredClone(doc))
                            }}
                          >
                            <span className="imported-template-thumb" aria-hidden>
                              <LibraryThumbImg
                                entry={entry}
                                sizeFallback={group.label}
                                peekEpoch={peekEpoch}
                                liveDoc={
                                  activeTemplateId &&
                                  entry.id === activeTemplateId
                                    ? activeThumbDoc
                                    : null
                                }
                              />
                            </span>
                            <span className="imported-template-meta">
                              <span className="imported-template-name">
                                {entry.name}
                              </span>
                              <span className="imported-template-blurb">
                                {group.label}
                                {entry.folderName ? ` · ${entry.folderName}` : ''}
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                    {group.entries.length > shown.length && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm stock-show-all"
                        onClick={() =>
                          setExpandedStockSizes((current) =>
                            new Set(current).add(`${group.key}::all`),
                          )
                        }
                      >
                        Show all {group.entries.length}
                      </button>
                    )}
                  </>
                )}
              </section>
            )
          })}
        </div>
      )}
      {packDrivesStock ? (
        <div className={`stock-builtins${showBuiltInStock ? ' is-open' : ' is-hidden'}`}>
          <div className="stock-builtins-bar">
            <button
              type="button"
              className={`stock-builtins-toggle${showBuiltInStock ? ' is-expanded' : ''}`}
              aria-expanded={showBuiltInStock}
              onClick={() => {
                setShowBuiltInStock((open) => {
                  const next = !open
                  saveShowBuiltInStock(next)
                  return next
                })
              }}
            >
              <span className="folder-chevron" aria-hidden>
                {I.chevron}
              </span>
              <span>Default templates</span>
              <span className="imported-count-badge">
                {visibleStockCards.length}
              </span>
            </button>
            {showBuiltInStock ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm stock-builtins-hide"
                onClick={() => {
                  setShowBuiltInStock(false)
                  saveShowBuiltInStock(false)
                }}
              >
                Hide
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm stock-builtins-hide"
                onClick={() => {
                  setShowBuiltInStock(true)
                  saveShowBuiltInStock(true)
                }}
              >
                Show
              </button>
            )}
          </div>
          {showBuiltInStock &&
            (visibleStockCards.length ? (
              stockCardGrid(visibleStockCards)
            ) : (
              <p className="hint">No default templates at {activeSizeLabel}.</p>
            ))}
        </div>
      ) : (
        stockCardGrid(visibleStockCards)
      )}

      {showLibrary && otherSaved.length > 0 && (
        <div className="library-templates-panel">
          <div className="library-templates-head">
            <h2>My Ramko templates</h2>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={refreshLibrary}
              title="Reload from this browser’s saved library"
            >
              Refresh
            </button>
          </div>
          <p className="hint">
            Labels you saved from the canvas (not from a zip pack). Synced to the
            central relay when connected.
          </p>
          <div className="template-grid">
            {otherSaved.map((entry) => {
              const latest = entry.versions[0]
              const doc = latest?.doc
              const active = activeName === entry.name
              const size = doc
                ? formatSizeInches(doc.size.w, doc.size.h)
                : `v${latest?.version ?? 1}`
              return (
                <button
                  key={entry.id}
                  type="button"
                  className={`template-card${active ? ' is-active' : ''}`}
                  disabled={!doc}
                  onClick={() => {
                    if (!doc || !onPickLibrary) return
                    onPickLibrary(structuredClone(doc), entry)
                  }}
                >
                  <span className="template-card-name">{entry.name}</span>
                  <span className="template-card-blurb">
                    {size} · Library v{latest?.version ?? 1}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="custom-size-panel">
        <h2>Custom size</h2>
        <p className="hint">
          Create a blank template at any width × height (thermal roll or sheet).
        </p>

        <div className="unit-toggle" role="group" aria-label="Size units">
          <button
            type="button"
            className={`btn btn-sm${unit === 'in' ? ' btn-primary' : ' btn-outline'}`}
            onClick={() => switchUnit('in')}
          >
            Inches
          </button>
          <button
            type="button"
            className={`btn btn-sm${unit === 'mm' ? ' btn-primary' : ' btn-outline'}`}
            onClick={() => switchUnit('mm')}
          >
            Millimeters
          </button>
        </div>

        <div className="row2">
          <label className="field-stack">
            Width ({unit})
            <input
              className="input"
              type="number"
              min={unit === 'in' ? 0.25 : 1}
              step={unit === 'in' ? 0.125 : 0.1}
              value={w}
              onChange={(e) => setW(Number(e.target.value))}
            />
          </label>
          <label className="field-stack">
            Height ({unit})
            <input
              className="input"
              type="number"
              min={unit === 'in' ? 0.25 : 1}
              step={unit === 'in' ? 0.125 : 0.1}
              value={h}
              onChange={(e) => setH(Number(e.target.value))}
            />
          </label>
        </div>

        <label className="field-stack">
          Template name (optional)
          <input
            className="input"
            type="text"
            placeholder={
              preview
                ? `Custom ${mmToInch(preview.w)}×${mmToInch(preview.h)}″`
                : 'Custom label'
            }
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <label className="check-row">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          Remember this size in My custom sizes
        </label>

        {preview && (
          <p className="hint custom-size-preview">
            {formatCustomSizeLabel(preview.w, preview.h)}
          </p>
        )}
        {error && <p className="hint warn-hint">{error}</p>}

        <button
          type="button"
          className="btn btn-primary"
          onClick={createCustom}
        >
          Create blank template
        </button>

        {presets.length > 0 && (
          <div className="saved-custom-sizes">
            <h3>My custom sizes</h3>
            <div className="template-grid">
              {presets.map((p) => (
                <div key={p.id} className="custom-size-card">
                  <button
                    type="button"
                    className="template-card"
                    onClick={() => applyPreset(p)}
                  >
                    <span className="template-card-name">{p.name}</span>
                    <span className="template-card-blurb">
                      {formatCustomSizeLabel(p.wMm, p.hMm)}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm custom-size-remove"
                    title="Remove saved size"
                    onClick={() => deletePreset(p.id)}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      </>)}
    </section>
  )
}
