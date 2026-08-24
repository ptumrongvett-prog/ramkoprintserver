import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  BarcodeSymbology,
  DataRow,
  ElementType,
  LabelDocument,
  LabelElement,
  TemplatePhoto,
} from './types/label'
import {
  createDefaultDocument,
  createElementAt,
  createJulianDateAt,
  createRunningSerialTextAt,
  duplicateElement,
} from './lib/defaults'
import { newId } from './lib/id'
import {
  loadWorkingDocument,
  loadWorkingMeta,
  saveWorkingDocument,
  saveWorkingMeta,
} from './lib/autoSave'
import {
  buildRowData,
  counterIdForDoc,
  defaultSerialConfig,
  formatSerialValue,
  peekDocNextSerial,
  withSerialSampleData,
} from './lib/serial'
import { stripAutoFit } from './lib/textAutoFit'
import { exportPdf, exportPng, saveBlob } from './lib/exportLabel'
import {
  SaveTemplateDialog,
  type SaveTemplateMode,
} from './components/SaveTemplateDialog'
import { getTheme, setTheme, type RamkoTheme } from './lib/theme'
import {
  canRedo,
  canUndo,
  commit,
  createHistory,
  redo,
  undo,
  type DocHistory,
} from './lib/history'
import type { BarcodeOption } from './lib/barcodeCatalog'
import {
  barcodeValueNeedsSample,
  defaultBarcodeSizeMm,
  squareBarcodeSize,
} from './lib/barcode'
import type { LabelTemplate } from './lib/templates'
import { LabelCanvas } from './components/LabelCanvas'
import { Inspector } from './components/Inspector'
import { BatchPrintPanel } from './components/BatchPrintPanel'
import { BarcodePicker } from './components/BarcodePicker'
import { ScanDialog } from './components/ScanDialog'
import { TemplateGallery } from './components/TemplateGallery'
import { FileGallery } from './components/FileGallery'
import { CanvasToolbar } from './components/CanvasToolbar'
import { LayersPanel } from './components/LayersPanel'
import { ContextMenu } from './components/ContextMenu'
import { PartsQuickPickMenu } from './components/PartsQuickPickMenu'
import { SymbolPickerMenu } from './components/SymbolPickerMenu'
import {
  LABEL_SYMBOLS,
  resolveLabelSymbolDataUrl,
  type LabelSymbolId,
} from './lib/labelSymbols'
import { TemplatePhotos } from './components/TemplatePhotos'
import { labelForSymbology } from './lib/barcodeCatalog'
import {
  IMPORT_ACCEPT,
  formatSizeInches,
  importAllAsLibraryTemplates,
  prepareImport,
  sizeFolderFromZipPath,
  summarizeImportWarnings,
  type ImportPickItem,
  type ImportResult,
} from './lib/import'
import {
  reloadDefaultLabelPack,
} from './lib/seedDefaultPack'
import { syncTemplatesFromFs01 } from './lib/fs01TemplateSync'
import { coerceSymbologyForValue, type DetectedAsset } from './lib/scan'
import { TEXT_BOX_PAD_MM } from './lib/elementGeometry'
import { measureTextBox } from './lib/textMetrics'
import {
  cropImageNormToDataUrl,
  cutImageRegion,
  photoCropRect,
} from './lib/cropImage'
import { ImportPicker } from './components/ImportPicker'
import type { ActiveLibrarySource, TemplateFolder } from './lib/templateLibrary'
import {
  cancelLibraryPrintRequest,
  checkInTemplate,
  claimLibraryPrintLock,
  ensureTemplateFolder,
  heartbeatLibraryCheckout,
  heartbeatLibraryPrintLock,
  libraryIdFromImportPath,
  loadLibrary,
  openLibraryTemplate,
  pullSharedTemplates,
  releaseLibraryCheckout,
  releaseLibraryPrintLock,
  requestLibraryPrintAccess,
  respondLibraryPrintRequest,
  syncLibraryEntry,
  patchLibrarySerialPreview,
  upsertLibraryTemplate,
} from './lib/templateLibrary'
import {
  hasLiveHolder,
  isGrantLive,
  isRequestPending,
  printLockHolderLabel,
  printRequesterLabel,
  watchTemplatePrintLock,
  PRINT_LOCK_ENABLED,
  PRINT_LOCK_HEARTBEAT_MS,
  PRINT_REQUEST_TTL_MS,
  type TemplatePrintLock,
} from './lib/printLock'
import { alignElements, type AlignMode } from './lib/align'
import {
  applyPartToDocument,
  createPartFieldSet,
  extractPartNumberFromDoc,
  looksLikePartNumber,
  partToSampleFields,
  type MasterPart,
  type PartApplyColumn,
} from './lib/partsMaster'
import { lookupCachedPart } from './lib/partsCatalog'
import {
  persistTextToShare,
  sizeFolderFromMm,
  sizeMmFromFolderName,
} from './lib/fileArchive'
import { buildBlankCustomSize } from './lib/templates'
import {
  nextTextRefName,
  normalizeRefName,
} from './lib/resolve'
import { isFullBleedBorder } from './lib/reflowLabel'
import { rotateLabelOrientation } from './lib/applyStock'
import {
  can,
  effectiveSession,
  ensureSeedUsers,
  getSession,
  isLockEnabled,
  logout,
  setSession,
  type AccessSession,
} from './lib/accessControl'
import { appendAudit, type AuditMeta } from './lib/audit'
import { pushAuditEntryOptional } from './lib/auditSync'
import { auditSheetUrl } from './lib/googleSheetsAudit'
import {
  isRelayConfigured,
  loadRelayConfig,
  stationName,
} from './lib/relay'
import { EnterprisePanel } from './components/EnterprisePanel'
import { LoginGate } from './components/LoginGate'
import { ReportBugButton } from './components/ReportBugDialog'
import './App.css'

const ZOOM_MIN = 0.5
const ZOOM_MAX = 4
const ZOOM_STEP = 0.25

type LeftTab = 'design' | 'data' | 'govern'

export default function App() {
  const restored = useMemo(() => {
    const saved = loadWorkingDocument()
    const meta = loadWorkingMeta()
    return { saved, meta }
  }, [])
  const [history, setHistory] = useState<DocHistory>(() =>
    createHistory(
      stripAutoFit(restored.saved ?? createDefaultDocument()),
    ),
  )
  const doc = history.present
  /** Last id is the primary (Inspector) selection. */
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const ids = restored.meta.selectedIds ?? []
    if (!restored.saved) return []
    const alive = new Set(restored.saved.elements.map((e) => e.id))
    return ids.filter((id) => alive.has(id))
  })
  const selectedId = selectedIds[selectedIds.length - 1] ?? null
  const [status, setStatus] = useState(() =>
    restored.saved
      ? `Restored “${restored.saved.name}” — changes auto-save`
      : 'Click + Barcode, or pick a template — drag empty label to box-select · Shift+click multi-select',
  )
  const [busy, setBusy] = useState(false)
  const [theme, setThemeState] = useState<RamkoTheme>(() => getTheme())
  const [snapOn, setSnapOn] = useState(true)
  const [gridOn, setGridOn] = useState(true)
  const [rulersOn] = useState(true)
  /** `null` = zoom to fit the canvas column. */
  const [zoom, setZoom] = useState<number | null>(null)
  const [effectiveZoom, setEffectiveZoom] = useState(1)
  const [leftTab, setLeftTab] = useState<LeftTab>(() => {
    const s = getSession()
    // Floor users always start on Labels / Home gallery — not a leftover Print tab.
    if (s && !can(s, 'design') && can(s, 'print')) return 'design'
    return restored.meta.leftTab ?? 'design'
  })
  /** Designer: File Gallery browse vs canvas editor. Print portal always browses on Labels. */
  const [libraryBrowse, setLibraryBrowse] = useState(true)
  /** Bumped on floor-user login so File Gallery resets to Home. */
  const [galleryHomeKey, setGalleryHomeKey] = useState(0)
  const [clipboard, setClipboard] = useState<LabelElement[]>([])
  /** Last canvas pointer (right-click / paste target) for ⌘V. */
  const pasteAtRef = useRef<{ x: number; y: number } | null>(null)
  /** Crop / Cut / Copy photo → drag a box on the image. */
  const [photoCrop, setPhotoCrop] = useState<{
    mode: 'crop' | 'cut' | 'copy'
    elementId: string
  } | null>(null)
  const [canvasMenu, setCanvasMenu] = useState<{
    clientX: number
    clientY: number
    xMm: number
    yMm: number
    elementId: string | null
  } | null>(null)
  /** Right-click Text/barcode on canvas → Load sheet / pick Part #. */
  const [canvasPartPick, setCanvasPartPick] = useState<{
    x: number
    y: number
  } | null>(null)
  /** Right-click canvas → Add symbol… (GHS / warning pictograms). */
  const [symbolPick, setSymbolPick] = useState<{
    x: number
    y: number
    xMm: number
    yMm: number
  } | null>(null)
  /** Floating Build panels opened from the canvas context menu. */
  const [buildFloat, setBuildFloat] = useState<'layers' | 'photos' | null>(null)
  /** Keep label-size / sample-data inspector open with no selection. */
  const [docSettingsOpen, setDocSettingsOpen] = useState(false)
  const [templateModal, setTemplateModal] = useState(false)
  const [importPick, setImportPick] = useState<{
    zipName: string
    items: ImportPickItem[]
    load: (path: string) => Promise<ImportResult>
  } | null>(null)
  const [barcodePickerOpen, setBarcodePickerOpen] = useState(false)
  const [barcodePickerMode, setBarcodePickerMode] = useState<'add' | 'edit'>(
    'add',
  )
  const [scanOpen, setScanOpen] = useState(false)
  const [saveDialogOpen, setSaveDialogOpen] = useState(false)
  const [saveDialogMode, setSaveDialogMode] =
    useState<SaveTemplateMode>('save')
  const [scanInitialImage, setScanInitialImage] = useState<string | undefined>()
  const [scanPlacement, setScanPlacement] = useState<
    { x: number; y: number } | undefined
  >()
  const [editFocusKey, setEditFocusKey] = useState(0)
  const [previewData, setPreviewData] = useState<DataRow>(() =>
    buildRowData(restored.saved ?? createDefaultDocument(), undefined, 0),
  )
  const [authTick, setAuthTick] = useState(0)
  const session = useMemo(() => {
    void authTick
    return effectiveSession()
  }, [authTick])
  const sessionRaw = getSession()
  const needsLogin =
    isLockEnabled() && (!sessionRaw || Boolean(sessionRaw.mustChangePin))
  /** Viewer (and operators): browse FS01 + fill prompts + print — no design. */
  const printOnlyUser = !can(session, 'design') && can(session, 'print')
  const openMode: 'edit' | 'readonly' = can(session, 'design')
    ? 'edit'
    : 'readonly'
  /** Full-width BarTender-style gallery on Labels / Build browse. */
  const showFileGallery =
    leftTab === 'design' && (printOnlyUser || libraryBrowse)
  const [erpRows, setErpRows] = useState<DataRow[] | null>(null)
  const [activeSource, setActiveSource] = useState<ActiveLibrarySource | null>(
    () => restored.meta.activeSource ?? null,
  )
  /** Forces TemplateGallery to re-read localStorage after background seed. */
  const [libraryEpoch, setLibraryEpoch] = useState(0)
  /** Live shared print-lock state for the open library template. */
  const [printLock, setPrintLock] = useState<TemplatePrintLock | null>(null)
  const [printRequestSent, setPrintRequestSent] = useState(false)
  /** Mirrors lock ownership so an in-flight heartbeat cannot report a stale loss. */
  const holdsPrintLockRef = useRef(false)
  const announcedRequestRef = useRef<string | null>(null)
  /** Ignores stale openLibraryTemplate results when the user clicks another card. */
  const libraryPickGenRef = useRef(0)
  /** Re-evaluates request expiry while a prompt is on screen. */
  const [, setLockTick] = useState(0)

  useEffect(() => {
    void ensureSeedUsers()
  }, [])

  // Label sizes left rail is FS01-only (\\FS01\…\templates). Do not auto-seed
  // the bundled Bartender1.zip — that would re-pollute the rail after prune.
  // Escape hatch: Govern / full library → "Reload shop pack".

  // Auto-pull Shared / Controlled labels from the master relay — no manual
  // "Pull shared labels" click. Runs app-wide (not only while Govern is open).
  useEffect(() => {
    if (needsLogin) return
    let cancelled = false
    let inFlight = false

    async function pullQuiet() {
      if (cancelled || inFlight) return
      const cfg = loadRelayConfig()
      if (!isRelayConfigured(cfg)) return
      inFlight = true
      try {
        const result = await pullSharedTemplates()
        if (cancelled) return
        if (result.added || result.updated) {
          setLibraryEpoch((n) => n + 1)
          setStatus(
            `Shared labels updated — ${result.added} new, ${result.updated} refreshed`,
          )
        }
      } catch {
        /* master offline — silent; Govern still shows link status */
      } finally {
        inFlight = false
      }
    }

    void pullQuiet()
    const timer = window.setInterval(() => void pullQuiet(), 25_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void pullQuiet()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [needsLogin])

  // Purge any leftover browser serial counters — cloud master only.
  useEffect(() => {
    void import('./lib/serialCounters').then((m) => m.clearSerialCounters())
  }, [])

  // Keep the open label’s next serial aligned with the cloud master so a stale
  // doc.serial.start from auto-save cannot stick on a station.
  useEffect(() => {
    if (needsLogin || !doc.serial) return
    let cancelled = false

    async function syncOpenSerial() {
      const id = counterIdForDoc(doc)
      if (!id || !doc.serial) return
      try {
        const { fetchCloudNext } = await import('./lib/cloudSerials')
        const cloudNext = await fetchCloudNext(id, doc.serial.start)
        if (cancelled) return
        if (cloudNext > doc.serial.start) {
          const nextSerial = { ...doc.serial, start: cloudNext }
          const patched = withSerialSampleData({
            ...doc,
            serial: nextSerial,
          })
          setHistory((h) =>
            commit(
              h,
              withSerialSampleData({ ...h.present, serial: nextSerial }),
              { record: false },
            ),
          )
          setPreviewData((prev) => buildRowData(patched, prev, 0))
          if (activeSource?.templateId) {
            patchLibrarySerialPreview(activeSource.templateId, patched)
          }
          // Redraw gallery thumbs in every size folder with the new next.
          setLibraryEpoch((n) => n + 1)
          setStatus(
            `Cloud serial refreshed — next ${formatSerialValue(nextSerial, cloudNext)}`,
          )
        }
      } catch {
        /* offline */
      }
    }

    void syncOpenSerial()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncOpenSerial()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(() => void syncOpenSerial(), 20_000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    needsLogin,
    activeSource?.templateId,
    doc.serial?.field,
    doc.name,
  ])

  // Auto-scan \\FS01\…\templates via the host Vite bridge (friend PCs need no UNC map).
  // Runs after a short delay so Controlled pull from the relay wins first.
  useEffect(() => {
    if (needsLogin) return
    let cancelled = false
    let inFlight = false

    async function syncFs01(reason: 'boot' | 'poll' | 'focus' = 'poll') {
      if (cancelled || inFlight) return
      inFlight = true
      try {
        // Prefer live Controlled metadata from the master before merging FS01.
        if (isRelayConfigured()) {
          await pullSharedTemplates().catch(() => null)
        }
        const result = await syncTemplatesFromFs01(
          getSession()?.name ?? session.name,
        )
        if (cancelled) return
        if (result.error) {
          // Boot/focus: surface why 2x1 (etc.) is empty. Poll stays quiet.
          if (reason !== 'poll') setStatus(result.error)
          return
        }
        if (
          result.added ||
          result.updated ||
          result.removedFolders ||
          result.removedEntries
        ) {
          setLibraryEpoch((n) => n + 1)
          const folders = result.folderNames.length
            ? ` · ${result.folderNames.join(', ')}`
            : ''
          const removed =
            result.removedFolders || result.removedEntries
              ? ` · removed ${result.removedFolders} folder${result.removedFolders === 1 ? '' : 's'}, ${result.removedEntries} label${result.removedEntries === 1 ? '' : 's'}`
              : ''
          if (reason !== 'poll' || result.added || result.updated || removed) {
            setStatus(
              `FS01 templates synced — ${result.added} new, ${result.updated} updated${folders}${removed}` +
                (result.failed ? ` · ${result.failed} failed` : ''),
            )
          }
        } else if (
          reason === 'boot' &&
          (result.scanned > 0 || result.shareFolders.length > 0)
        ) {
          // Ensure size folders from FS01 appear on the left rail (collapsed).
          setLibraryEpoch((n) => n + 1)
        }
      } finally {
        inFlight = false
      }
    }

    const boot = window.setTimeout(() => void syncFs01('boot'), 800)
    const timer = window.setInterval(() => void syncFs01('poll'), 60_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncFs01('focus')
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearTimeout(boot)
      window.clearInterval(timer)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [needsLogin, session.name])

  /** Manual escape hatch when someone deleted pack folders or templates. */
  async function handleReloadDefaultPack() {
    setStatus('Reloading default label pack…')
    const author = getSession()?.name ?? session.name
    const result = await reloadDefaultLabelPack(author)
    setLibraryEpoch((n) => n + 1)
    if (result.status === 'seeded') {
      setStatus(
        `Reloaded default label pack (${result.saved + result.updated} templates) — ${result.folderNames.join(', ')}`,
      )
    } else if (result.status === 'failed') {
      setStatus(result.error)
    }
  }

  async function handleSyncFs01() {
    setStatus('Scanning FS01 templates…')
    const result = await syncTemplatesFromFs01(
      getSession()?.name ?? session.name,
    )
    setLibraryEpoch((n) => n + 1)
    if (result.error) {
      setStatus(result.error)
      return
    }
    // Expand folders that actually received files; list always includes every FS01 folder.
    if (result.folderNames.length) {
      const { revealShareFolders } = await import('./lib/fs01TemplateSync')
      revealShareFolders(result.folderNames)
    }
    const folders = result.shareFolders.length
      ? ` · folders ${result.shareFolders.join(', ')}`
      : ''
    const removed =
      result.removedFolders || result.removedEntries
        ? ` · removed ${result.removedFolders} folder${result.removedFolders === 1 ? '' : 's'}, ${result.removedEntries} label${result.removedEntries === 1 ? '' : 's'}`
        : ''
    setStatus(
      result.added || result.updated || removed
        ? `FS01 templates synced — ${result.added} new, ${result.updated} updated${folders}${removed}` +
            (result.failed ? ` · ${result.failed} failed` : '')
        : result.scanned
          ? `FS01 up to date (${result.scanned} templates)${folders}`
          : result.shareFolders.length
            ? `FS01 folders ready${folders} — no .ramko.json yet`
            : 'No templates folder on FS01',
    )
  }

  /**
   * After each successful print — save .ramko.json with the next serial,
   * update the open document, and mirror Controlled to the master when applicable.
   * Controlled cloud save pads +1 past lastPrinted so the next station gets
   * the following number (A→000001, B→000002, C→000003).
   */
  async function handleAutoSaveAfterPrint(
    printedDoc: LabelDocument,
    info: { lastPrinted?: number; nextSerial?: number } = {},
  ) {
    const step = printedDoc.serial?.step || 1
    let nextFromPrint =
      info.nextSerial ??
      (info.lastPrinted != null
        ? info.lastPrinted + step
        : printedDoc.serial?.start)

    // Cloud: pad next = lastPrinted + 1 (never rewind / never local).
    if (printedDoc.serial) {
      try {
        const {
          bumpCloudSerialAtLeast,
          fetchCloudNext,
          CLOUD_STATION_SAVE_PAD,
        } = await import('./lib/cloudSerials')
        const id = counterIdForDoc(printedDoc)
        if (id) {
          const lastPrinted =
            info.lastPrinted ??
            (nextFromPrint != null ? nextFromPrint - step : null)
          if (lastPrinted != null && lastPrinted >= 0) {
            const padded = await bumpCloudSerialAtLeast(
              id,
              lastPrinted + CLOUD_STATION_SAVE_PAD,
              session.name,
            )
            nextFromPrint = Math.max(nextFromPrint ?? 0, padded)
          } else {
            const cloudNext = await fetchCloudNext(id, nextFromPrint ?? 1)
            nextFromPrint = Math.max(nextFromPrint ?? 0, cloudNext)
          }
        }
      } catch {
        /* keep allocate next */
      }
    }

    let toSave: LabelDocument =
      printedDoc.serial && nextFromPrint != null
        ? {
            ...printedDoc,
            serial: { ...printedDoc.serial, start: nextFromPrint },
          }
        : printedDoc

    const filename = `${toSave.name
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-|-$/g, '') || 'label'}.ramko.json`
    const sizeFolder = sizeFolderFromMm(toSave.size.w, toSave.size.h)

    try {
      // Monotonic FS01 write — refuse to clobber a higher serial already on share.
      if (toSave.serial) {
        try {
          const rel = `templates/${sizeFolder}/${filename}`
          const res = await fetch(
            `/__ramko/templates/file?path=${encodeURIComponent(rel)}`,
            { cache: 'no-store' },
          )
          if (res.ok) {
            const body = (await res.json()) as { ok?: boolean; text?: string }
            if (body.ok && body.text) {
              const prev = JSON.parse(body.text) as LabelDocument
              const prevStart = Math.floor(Number(prev.serial?.start) || 0)
              if (prevStart > toSave.serial.start) {
                toSave.serial = { ...toSave.serial, start: prevStart }
              }
            }
          }
        } catch {
          /* optional */
        }
      }

      toSave = withSerialSampleData(toSave)

      // Keep the open canvas on the reserved next (cloud pad for Controlled).
      if (toSave.serial) {
        setHistory((h) =>
          commit(
            h,
            withSerialSampleData({ ...h.present, serial: toSave.serial }),
            { record: false },
          ),
        )
      }

      const path = await persistTextToShare(
        JSON.stringify(toSave, null, 2),
        filename,
        { category: 'templates', subfolder: sizeFolder },
      )
      // Keep the Design left rail in sync with FS01 after every print save.
      const folder = ensureTemplateFolder(sizeFolder)
      const libraryId =
        activeSource?.templateId ||
        libraryIdFromImportPath(`templates/${sizeFolder}/${filename}`)
      if (
        activeSource?.controlled &&
        activeSource.templateId &&
        toSave.serial
      ) {
        const masterSource = {
          enabled: true as const,
          counterId: counterIdForDoc(toSave) ?? undefined,
          serialField: toSave.serial.field,
          createdAt: new Date().toISOString(),
          createdBy: session.name,
        }
        const entry = checkInTemplate(
          toSave,
          session.name,
          'Auto-saved after print',
          libraryId,
          folder,
          masterSource,
          true,
        )
        void syncLibraryEntry(entry, masterSource).catch(() => null)
      } else {
        upsertLibraryTemplate(
          libraryId,
          toSave,
          session.name,
          'Auto-saved after print',
          folder,
          { skipRelayMirror: true },
        )
      }
      setLibraryEpoch((n) => n + 1)
      void import('./lib/fs01TemplateSync').then(({ revealShareFolders }) => {
        revealShareFolders([sizeFolder])
      })
      window.setTimeout(() => {
        setStatus((prev) => {
          if (prev.includes('auto-saved →')) return prev
          const base =
            prev.startsWith('Printed') ||
            prev.startsWith('Sent') ||
            prev.startsWith('PDF')
              ? prev
              : `Printed “${toSave.name}”`
          const serialNote =
            toSave.serial != null
              ? ` · next ${formatSerialValue(toSave.serial, toSave.serial.start)}`
              : ''
          return `${base} · auto-saved → ${path}${serialNote}`
        })
      }, 50)
    } catch (err) {
      const why = err instanceof Error ? err.message : 'share unreachable'
      window.setTimeout(() => {
        setStatus((prev) =>
          prev.includes('auto-save failed')
            ? prev
            : `${prev} · auto-save failed (${why})`,
        )
      }, 50)
    }
  }

  // Sign-out / login gate: release Controlled exclusive edit.
  useEffect(() => {
    if (!needsLogin) return
    void clearActiveSource()
    // clearActiveSource is stable enough for this auth edge; avoid re-release loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsLogin])

  // Persist active Controlled checkout so refresh can keep the lease.
  useEffect(() => {
    saveWorkingMeta({
      leftTab,
      selectedIds,
      activeSource,
    })
  }, [leftTab, selectedIds, activeSource])

  // Heartbeat Controlled exclusive edit while open.
  useEffect(() => {
    if (
      !activeSource?.controlled ||
      activeSource.mode !== 'edit' ||
      !activeSource.checkoutSessionId
    ) {
      return
    }
    const beat = () => {
      void heartbeatLibraryCheckout(activeSource).catch(() => {
        setStatus('Controlled checkout lease lost — re-open from Govern to edit')
        setActiveSource((s) =>
          s ? { ...s, mode: 'readonly', checkoutSessionId: undefined } : s,
        )
      })
    }
    beat()
    const timer = window.setInterval(beat, 2 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [activeSource])

  useEffect(() => {
    holdsPrintLockRef.current = Boolean(activeSource?.printLockOk)
  }, [activeSource?.printLockOk])

  // Heartbeat exclusive template print lock (one computer at a time).
  useEffect(() => {
    if (!PRINT_LOCK_ENABLED) return
    if (!activeSource?.printLockOk || !activeSource.printSessionId) return
    const beat = () => {
      void heartbeatLibraryPrintLock(activeSource).catch(() => {
        // A deliberate hand-over already dropped the lock — not a failure.
        if (!holdsPrintLockRef.current) return
        holdsPrintLockRef.current = false
        setStatus(
          'Print lock lost — another computer took this template, or the lease expired. Ask for access to print.',
        )
        setActiveSource((s) =>
          s
            ? {
                ...s,
                printLockOk: false,
                printLockedBy: 'lock lost — ask for access',
              }
            : s,
        )
      })
    }
    beat()
    const timer = window.setInterval(beat, PRINT_LOCK_HEARTBEAT_MS)
    return () => window.clearInterval(timer)
  }, [activeSource])

  // Re-claim / refresh exclusive print lock whenever a library template is open.
  useEffect(() => {
    if (!PRINT_LOCK_ENABLED) return
    if (!activeSource?.templateId) return
    let cancelled = false
    const base = activeSource
    void claimLibraryPrintLock(base, effectiveSession().name).then((next) => {
      if (cancelled) {
        if (next.printLockOk && next.printSessionId) {
          void releaseLibraryPrintLock(next)
        }
        return
      }
      setActiveSource((prev) => {
        if (!prev || prev.templateId !== next.templateId) return prev
        if (
          prev.printLockOk === next.printLockOk &&
          prev.printSessionId === next.printSessionId &&
          prev.printLockedBy === next.printLockedBy
        ) {
          return prev
        }
        return { ...prev, ...next }
      })
      if (!next.printLockOk) {
        setStatus(
          `Print locked — in use by ${next.printLockedBy || 'another computer'}`,
        )
      }
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSource?.templateId])

  // Live shared lock state — drives the request / allow / deny prompts.
  useEffect(() => {
    if (!PRINT_LOCK_ENABLED) {
      setPrintLock(null)
      setPrintRequestSent(false)
      return
    }
    const templateId = activeSource?.templateId
    if (!templateId) {
      setPrintLock(null)
      setPrintRequestSent(false)
      return
    }
    return watchTemplatePrintLock(templateId, setPrintLock)
  }, [activeSource?.templateId])

  // Reconcile ownership from the shared doc — the database is the referee.
  useEffect(() => {
    if (!PRINT_LOCK_ENABLED) return
    const mine = activeSource?.printSessionId
    if (!activeSource?.templateId || !mine || !printLock) return
    if (printLock.templateId !== activeSource.templateId) return

    const iHold = printLock.sessionId === mine && hasLiveHolder(printLock)
    if (iHold === Boolean(activeSource.printLockOk)) return

    if (iHold) {
      setActiveSource((s) =>
        s ? { ...s, printLockOk: true, printLockedBy: undefined } : s,
      )
      return
    }
    const heldBy = hasLiveHolder(printLock)
      ? printLockHolderLabel(printLock)
      : isGrantLive(printLock)
        ? printLock.grantedToName || 'another computer'
        : 'another computer'
    setActiveSource((s) =>
      s ? { ...s, printLockOk: false, printLockedBy: heldBy } : s,
    )
  }, [printLock, activeSource])

  // The holder handed it to us — pick it up automatically.
  useEffect(() => {
    if (!PRINT_LOCK_ENABLED) return
    const mine = activeSource?.printSessionId
    if (!activeSource?.templateId || !mine) return
    if (activeSource.printLockOk) return
    if (!printLock || printLock.grantedTo !== mine || !isGrantLive(printLock)) {
      return
    }
    let cancelled = false
    const base = activeSource
    void claimLibraryPrintLock(base, effectiveSession().name).then((next) => {
      if (cancelled) return
      setActiveSource((prev) =>
        prev && prev.templateId === next.templateId ? { ...prev, ...next } : prev,
      )
      if (next.printLockOk) {
        setPrintRequestSent(false)
        setStatus(
          'Access granted — you now hold this template and can print. The other station is locked out until you release it.',
        )
      }
    })
    return () => {
      cancelled = true
    }
  }, [printLock, activeSource])

  // Tell the asking station their request was declined.
  useEffect(() => {
    if (!PRINT_LOCK_ENABLED) return
    const mine = activeSource?.printSessionId
    if (!mine || !printLock || printLock.deniedSessionId !== mine) return
    if (!printRequestSent) return
    setPrintRequestSent(false)
    setStatus(
      `Access declined by ${printLock.deniedByName || 'the holder'} — they are still printing this template.`,
    )
  }, [printLock, activeSource?.printSessionId, printRequestSent])

  // Gentle nudge for the holder when they are not on the print tab.
  useEffect(() => {
    if (!PRINT_LOCK_ENABLED) return
    const mine = activeSource?.printSessionId
    const req = printLock?.request
    if (!mine || !activeSource?.printLockOk || !req || !isRequestPending(printLock)) {
      if (!req) announcedRequestRef.current = null
      return
    }
    if (req.sessionId === mine || announcedRequestRef.current === req.sessionId) {
      return
    }
    announcedRequestRef.current = req.sessionId
    setStatus(
      `${printRequesterLabel(req)} is asking to print “${doc.name}” — open Data & Print to allow or decline.`,
    )
  }, [printLock, activeSource, doc.name])

  // Keep the request prompt honest as its lease runs out.
  useEffect(() => {
    if (!PRINT_LOCK_ENABLED || !printLock?.request) return
    const timer = window.setInterval(() => setLockTick((n) => n + 1), 15_000)
    return () => window.clearInterval(timer)
  }, [printLock?.request])

  // Keep our pending request alive so the holder's prompt does not expire.
  useEffect(() => {
    if (!PRINT_LOCK_ENABLED) return
    if (!printRequestSent || !activeSource?.templateId) return
    if (activeSource.printLockOk) return
    const refresh = () => {
      void requestLibraryPrintAccess(activeSource, effectiveSession().name).catch(
        () => null,
      )
    }
    const timer = window.setInterval(refresh, Math.floor(PRINT_REQUEST_TTL_MS / 3))
    return () => window.clearInterval(timer)
  }, [printRequestSent, activeSource])

  // Release Controlled checkout + print lock on tab close / unload.
  useEffect(() => {
    const release = () => {
      if (activeSource?.controlled && activeSource.checkoutSessionId) {
        void releaseLibraryCheckout(activeSource)
      }
      if (activeSource?.printSessionId) {
        void releaseLibraryPrintLock(activeSource)
      }
    }
    window.addEventListener('pagehide', release)
    window.addEventListener('beforeunload', release)
    return () => {
      window.removeEventListener('pagehide', release)
      window.removeEventListener('beforeunload', release)
    }
  }, [activeSource])

  async function clearActiveSource(opts?: {
    saveDoc?: LabelDocument
    announce?: string
  }) {
    const prev = activeSource
    if (prev?.controlled && prev.checkoutSessionId) {
      await releaseLibraryCheckout(prev, {
        doc: opts?.saveDoc,
        name: opts?.saveDoc?.name,
      })
    }
    if (prev?.printSessionId) {
      await releaseLibraryPrintLock(prev)
    }
    setActiveSource(null)
    setPrintLock(null)
    setPrintRequestSent(false)
    if (opts?.announce) setStatus(opts.announce)
  }

  /** Blocked station asks the holder to hand the template over. */
  async function handleRequestPrintAccess() {
    if (!activeSource?.templateId) return
    try {
      const result = await requestLibraryPrintAccess(
        activeSource,
        effectiveSession().name,
      )
      if (result.status === 'free') {
        const next = await claimLibraryPrintLock(
          activeSource,
          effectiveSession().name,
        )
        setActiveSource((s) =>
          s && s.templateId === next.templateId ? { ...s, ...next } : s,
        )
        setStatus(
          next.printLockOk
            ? 'Template was free — you now hold the exclusive print lock'
            : `Still locked by ${next.printLockedBy || 'another computer'}`,
        )
        return
      }
      if (result.status === 'self') return
      if (result.status === 'busy') {
        setStatus(
          `${result.otherRequester} already asked for this template — waiting on the holder’s answer.`,
        )
        return
      }
      setPrintRequestSent(true)
      setStatus(
        `Access requested — waiting for ${result.holderLabel} to allow or decline.`,
      )
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : 'Could not request print access',
      )
    }
  }

  async function handleCancelPrintRequest() {
    if (!activeSource?.templateId) return
    await cancelLibraryPrintRequest(activeSource).catch(() => null)
    setPrintRequestSent(false)
    setStatus('Access request withdrawn')
  }

  /** Holder answers: allow hands over print, decline keeps the lock here. */
  async function handleRespondPrintRequest(approve: boolean) {
    if (!activeSource?.templateId || !activeSource.printLockOk) return
    try {
      const result = await respondLibraryPrintRequest(
        activeSource,
        approve,
        effectiveSession().name,
      )
      if (!result) return
      if (approve) {
        holdsPrintLockRef.current = false
        announcedRequestRef.current = null
        setActiveSource((s) =>
          s
            ? {
                ...s,
                printLockOk: false,
                printLockedBy: result.requesterLabel,
              }
            : s,
        )
        setStatus(
          `Handed printing to ${result.requesterLabel} — you cannot print this template until you ask for it back.`,
        )
        return
      }
      setStatus(`Declined ${result.requesterLabel} — you keep the print lock.`)
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : 'Could not answer the request',
      )
    }
  }

  function audit(
    action: Parameters<typeof appendAudit>[0]['action'],
    detail: string,
    meta?: AuditMeta,
  ) {
    const s = effectiveSession()
    const entries = appendAudit({
      user: meta?.operator?.trim() || s.name,
      role: s.role,
      action,
      detail,
      station: stationName(),
      meta,
    })
    pushAuditEntryOptional(entries[0]!)
  }

  function handleLoggedIn(s: AccessSession) {
    setSession(s)
    setAuthTick((t) => t + 1)
    // Floor users (viewer/operator): always land on Labels → Home gallery.
    if (!can(s, 'design') && can(s, 'print')) {
      setLeftTab('design')
      setLibraryBrowse(true)
      setGalleryHomeKey((k) => k + 1)
      saveWorkingMeta({
        leftTab: 'design',
        selectedIds: [],
        activeSource: null,
      })
    }
    const entries = appendAudit({
      user: s.name,
      role: s.role,
      action: 'login',
      detail: `password login · station ${stationName()}`,
      station: stationName(),
      meta: { hostname: stationName(), success: true },
    })
    pushAuditEntryOptional(entries[0]!)
    setStatus(`Signed in as ${s.name}`)
  }

  function handleLogout() {
    const s = getSession()
    if (s) {
      const entries = appendAudit({
        user: s.name,
        role: s.role,
        action: 'logout',
        detail: `signed out · station ${stationName()}`,
        station: stationName(),
        meta: { hostname: stationName(), success: true },
      })
      pushAuditEntryOptional(entries[0]!)
    }
    logout()
    setAuthTick((t) => t + 1)
    setStatus('Signed out')
  }

  const selected = useMemo(
    () => doc.elements.find((e) => e.id === selectedId) ?? null,
    [doc.elements, selectedId],
  )

  /** Every selected object, in selection order — the inspector writes to all. */
  const selectedElements = useMemo(
    () =>
      selectedIds
        .map((id) => doc.elements.find((e) => e.id === id))
        .filter((e): e is LabelElement => Boolean(e)),
    [doc.elements, selectedIds],
  )

  // Persist the open label + tab/selection so refresh keeps every edit.
  useEffect(() => {
    const t = window.setTimeout(() => {
      saveWorkingDocument(doc)
      saveWorkingMeta({ leftTab, selectedIds, activeSource })
    }, 150)
    return () => window.clearTimeout(t)
  }, [doc, leftTab, selectedIds, activeSource])

  useEffect(() => {
    const flush = () => {
      saveWorkingDocument(doc)
      saveWorkingMeta({ leftTab, selectedIds, activeSource })
    }
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  }, [doc, leftTab, selectedIds, activeSource])

  function setDoc(
    next: LabelDocument | ((d: LabelDocument) => LabelDocument),
    opts?: { record?: boolean },
  ) {
    setHistory((h) => {
      const value = typeof next === 'function' ? next(h.present) : next
      return commit(h, value, opts)
    })
  }

  function updateDoc(patch: Partial<LabelDocument>) {
    setDoc((d) => {
      const next = { ...d, ...patch }
      setPreviewData((prev) => buildRowData(next, prev, 0))
      return next
    })
  }

  function updateElement(id: string, patch: Partial<LabelElement>) {
    setDoc((d) => {
      const prevEl = d.elements.find((e) => e.id === id)
      // Ignore accidental empty writes (focus/blur while a pick menu is open).
      if (
        prevEl &&
        typeof patch.value === 'string' &&
        !patch.value.trim() &&
        typeof (prevEl as { value?: string }).value === 'string' &&
        String((prevEl as { value?: string }).value).trim() &&
        (prevEl.type === 'text' || prevEl.type === 'barcode')
      ) {
        const { value: _cleared, ...rest } = patch
        if (!Object.keys(rest).length) return d
        patch = rest as Partial<LabelElement>
      }

      const nextEls = d.elements.map((el) =>
        el.id === id ? ({ ...el, ...patch } as LabelElement) : el,
      )
      let next: LabelDocument = { ...d, elements: nextEls }
      // Only when the edited value itself looks like a Part# — not DESC/sentences.
      if (typeof patch.value === 'string' && looksLikePartNumber(patch.value)) {
        const el = nextEls.find((e) => e.id === id)
        const ref = (
          el && el.type === 'text' ? el.refName || '' : ''
        ).toUpperCase()
        const skipDescField = /PRODUCT_NAME|DESC|DESCRIPTION|PNAME/.test(ref)
        const isQtyBarcode =
          el?.type === 'barcode' && /^QTY\b/i.test(patch.value.trim())
        if (
          el &&
          (el.type === 'barcode' || el.type === 'text') &&
          !skipDescField &&
          !isQtyBarcode
        ) {
          const master = lookupCachedPart(patch.value)
          if (master) {
            next = applyPartToDocument(next, master, {
              columns: ['part', 'description', 'customer'],
            })
            const fields = partToSampleFields(master, [
              'part',
              'description',
              'customer',
            ])
            setPreviewData((prev) => ({
              ...buildRowData(next, prev, 0),
              ...fields,
            }))
          }
        }
      }
      return next
    })
  }

  /** Arrow-key nudge — 1 mm; Shift = 0.1 mm. Holding key repeats (browser). */
  function nudgeSelected(
    dx: number,
    dy: number,
    opts?: { record?: boolean },
  ) {
    if (!selectedIds.length) return
    const ids = new Set(selectedIds)
    setDoc((d) => {
      return {
        ...d,
        elements: d.elements.map((el) => {
          if (!ids.has(el.id) || isFullBleedBorder(el, d.size)) return el
          // Position only. Cap the reserved footprint so a wide text wrap-box
          // on a 1×1″ label cannot pin x/y (felt like arrows “did nothing”).
          const reserveW = Math.min(1, Math.max(0.2, Number(el.w) || 0.2))
          const reserveH = Math.min(1, Math.max(0.2, Number(el.h) || 0.2))
          const x = Math.round((el.x + dx) * 1000) / 1000
          const y = Math.round((el.y + dy) * 1000) / 1000
          return {
            ...el,
            x: Math.min(Math.max(0, x), Math.max(0, d.size.w - reserveW)),
            y: Math.min(Math.max(0, y), Math.max(0, d.size.h - reserveH)),
          } as LabelElement
        }),
      }
    }, opts)
  }

  function updateElements(
    patches: { id: string; patch: Partial<LabelElement> }[],
  ) {
    if (!patches.length) return
    const map = new Map(patches.map((p) => [p.id, p.patch]))
    setDoc((d) => ({
      ...d,
      elements: d.elements.map((el) => {
        const patch = map.get(el.id)
        return patch ? ({ ...el, ...patch } as LabelElement) : el
      }),
    }))
  }

  function replaceDoc(next: LabelDocument) {
    setDoc(next)
    setPreviewData((prev) => buildRowData(next, prev, 0))
  }

  function applyTemplate(tpl: LabelTemplate) {
    applyCustomDocument(
      tpl.build(),
      `Template: ${tpl.name} — customize on the canvas`,
    )
  }

  function applyCustomDocument(next: LabelDocument, statusMsg?: string) {
    const normalized = stripAutoFit(next)
    void clearActiveSource().then(() => {
      setHistory(createHistory(normalized))
      setSelectedIds([])
      setPreviewData(
        buildRowData(normalized, undefined, 0, { controlled: false }),
      )
      setTemplateModal(false)
      setLeftTab('design')
      setStatus(
        statusMsg ??
          `Custom ${next.size.w}×${next.size.h} mm — add barcodes, text, and boxes`,
      )
    })
  }

  function loadLibraryDoc(
    next: LabelDocument,
    source: ActiveLibrarySource | null = null,
    opts?: { leftTab?: LeftTab },
  ) {
    // Show the canvas immediately — never wait on checkout/checkin network.
    const prev = activeSource
    if (
      prev &&
      (prev.checkoutSessionId || prev.printSessionId) &&
      prev.templateId !== source?.templateId
    ) {
      void clearActiveSource()
    }

    let lockedSource = source
    if (source?.templateId && PRINT_LOCK_ENABLED) {
      void claimLibraryPrintLock(source, effectiveSession().name).then(
        (claimed) => {
          setActiveSource((cur) =>
            cur?.templateId === claimed.templateId
              ? { ...cur, ...claimed }
              : cur,
          )
          if (!claimed.printLockOk) {
            setStatus(
              `Opened “${next.name}” — print locked by ${claimed.printLockedBy || 'another computer'}`,
            )
          }
        },
      )
    }

    const normalized = stripAutoFit(next)
    setActiveSource(lockedSource)
    setHistory(createHistory(normalized))
    setSelectedIds([])
    setPreviewData(
      buildRowData(normalized, undefined, 0, {
        controlled: Boolean(lockedSource?.controlled),
      }),
    )
    // Gallery → print form uses leftTab: 'data'. Default: edit → Build, readonly → Data.
    setLeftTab(
      opts?.leftTab ??
        (lockedSource?.mode === 'readonly' ? 'data' : 'design'),
    )
  }

  /** Blank label in a size folder — match siblings’ real size when present. */
  function createBlankLabelInFolder(folder: TemplateFolder) {
    // Prefer the most common document size already in this folder (shop packs
    // often name folders 2x1 while .btw TemplateSize is 1.8×1).
    const siblingSizes = loadLibrary()
      .filter((e) => e.folderId === folder.id)
      .map((e) => e.versions[0]?.doc?.size)
      .filter((s): s is { w: number; h: number } => Boolean(s))
    let size: { w: number; h: number } | null = null
    if (siblingSizes.length) {
      const tally = new Map<string, { size: { w: number; h: number }; n: number }>()
      for (const s of siblingSizes) {
        const key = `${s.w.toFixed(3)}x${s.h.toFixed(3)}`
        const cur = tally.get(key)
        if (cur) cur.n++
        else tally.set(key, { size: s, n: 1 })
      }
      size = [...tally.values()].sort((a, b) => b.n - a.n)[0]!.size
    } else {
      size = sizeMmFromFolderName(folder.name)
    }
    if (!size) {
      setStatus(
        `Folder “${folder.name}” is not a size name (e.g. 2x1) — rename it or pick another folder`,
      )
      return
    }
    const suggested = `Blank ${folder.name}`
    const name = window.prompt('New label name', suggested)?.trim()
    if (!name) return
    const blank = buildBlankCustomSize(size.w, size.h, name)
    const entry = checkInTemplate(
      blank,
      session.name,
      `Blank ${folder.name}`,
      undefined,
      folder,
    )
    setLibraryEpoch((n) => n + 1)
    void import('./lib/fs01TemplateSync').then(({ revealShareFolders }) => {
      revealShareFolders([folder.name])
    })
    pickLibraryEntry(entry)
    setStatus(`Created “${name}” in ${folder.name}`)
  }

  function pickLibraryEntry(
    entry: { id: string; name: string; masterSource?: { enabled?: boolean } },
    localDoc?: LabelDocument,
  ) {
    const gen = ++libraryPickGenRef.current
    const mode = openMode
    const preferControlledMaster = Boolean(entry.masterSource?.enabled)
    if (!printOnlyUser) setLibraryBrowse(false)

    // Instant preview from the card — do not wait for master/FS01.
    if (localDoc) {
      loadLibraryDoc(
        structuredClone(localDoc),
        {
          templateId: entry.id,
          controlled: preferControlledMaster,
          mode,
          checkedOutBy: mode === 'edit' ? session.name : undefined,
        },
        { leftTab: 'data' },
      )
      setStatus(
        printOnlyUser
          ? `Print “${entry.name}” — fill the form, then Print`
          : `Opened “${entry.name}” — fill values and Print`,
      )
    } else {
      setLeftTab('data')
    }

    // Shared labels may prefer the live FS01 share file. Controlled masters
    // must come from the relay — FS01 often has a different size/orientation
    // copy (e.g. portrait 4x6-Waymo) that wiped the shipping-label layout.
    void (async () => {
      let loadedFromShare = false
      if (!preferControlledMaster) {
        try {
          const hint = localDoc
            ? { ...localDoc, name: entry.name }
            : { ...createDefaultDocument(), name: entry.name }
          const { fetchShareLabelDocument } = await import(
            './lib/fs01TemplateSync'
          )
          const fromShare = await fetchShareLabelDocument(hint)
          if (gen !== libraryPickGenRef.current) return
          if (fromShare) {
            loadedFromShare = true
            loadLibraryDoc(
              fromShare,
              {
                templateId: entry.id,
                controlled: false,
                mode,
                checkedOutBy: mode === 'edit' ? session.name : undefined,
              },
              { leftTab: 'data' },
            )
            setStatus(
              printOnlyUser
                ? `Print “${entry.name}” — fill the form, then Print`
                : `Opened “${entry.name}” — fill values and Print`,
            )
          }
        } catch {
          /* optional — library / relay still tried below */
        }
      }

      try {
        const result = await openLibraryTemplate(
          entry.id,
          session.name,
          mode === 'readonly' ? { preferReadonly: true } : {},
        )
        if (gen !== libraryPickGenRef.current) return
        if (!result.ok && result.conflict) {
          // Keep FS01/local layout; only mark read-only Controlled source.
          setActiveSource(result.source)
          setStatus(
            `Checked out by ${result.checkedOutBy} — opened read-only.`,
          )
          return
        }
        if (!result.ok) return
        if (loadedFromShare && !result.source.controlled) {
          // Layout already correct from FS01 — attach Shared metadata only.
          setActiveSource({
            ...result.source,
            mode: mode === 'readonly' ? 'readonly' : result.source.mode,
          })
          setStatus(
            printOnlyUser
              ? `Print “${entry.name}” — fill the form, then Print`
              : `Opened “${entry.name}” — fill values and Print`,
          )
          return
        }
        loadLibraryDoc(
          result.doc,
          {
            ...result.source,
            mode: mode === 'readonly' ? 'readonly' : result.source.mode,
          },
          { leftTab: 'data' },
        )
        setStatus(
          printOnlyUser
            ? `Print “${entry.name}” — fill the form, then Print`
            : `Opened “${entry.name}” — fill values and Print`,
        )
      } catch (err: unknown) {
        if (gen !== libraryPickGenRef.current) return
        if (localDoc || loadedFromShare) {
          setStatus(
            `Opened “${entry.name}”` +
              (err instanceof Error ? ` · ${err.message}` : ''),
          )
          return
        }
        setStatus(
          err instanceof Error ? err.message : 'Could not open template',
        )
      }
    })()
  }

  function addElement(type: ElementType, at?: { x: number; y: number }) {
    // Same path for barcode, box, text — place immediately (picker = change type).
    const el = createElementAt(type, doc.size, at)
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }))
    setSelectedIds([el.id])
    if (type === 'text' || type === 'barcode') {
      setEditFocusKey((k) => k + 1)
    }
    setStatus(
      type === 'barcode'
        ? at
          ? 'Added barcode at cursor — double-click to change type'
          : 'Added barcode — double-click to change type'
        : at
          ? `Added ${type} at cursor — edit on the right`
          : `Added ${type} — edit on the right`,
    )
  }

  /** Auto 5-digit Julian (YYDDD); day rolls at 06:00, not midnight. */
  function addJulianDate(at?: { x: number; y: number }) {
    const el = createJulianDateAt(doc.size, at)
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }))
    setSelectedIds([el.id])
    setStatus('Added Julian date (YYDDD) — auto at print · day starts 6:00 AM')
  }

  /** Right-click → Add symbol… — place a GHS / lab-safety pictogram as an image. */
  async function addSymbol(id: LabelSymbolId, at: { x: number; y: number }) {
    const el = createElementAt('image', doc.size, at)
    if (el.type !== 'image') return
    const side = Math.max(
      8,
      Math.min(16, doc.size.w * 0.22, doc.size.h * 0.5),
    )
    const name =
      LABEL_SYMBOLS.find((s) => s.id === id)?.name ?? String(id)
    try {
      const src = await resolveLabelSymbolDataUrl(id)
      const next = {
        ...el,
        w: side,
        h: side,
        x: at.x - side / 2,
        y: at.y - side / 2,
        src,
        name,
      }
      setDoc((d) =>
        withPhotoAssets({ ...d, elements: [...d.elements, next] }, [next]),
      )
      setSelectedIds([next.id])
      setStatus(`Added symbol “${name}” — drag to position`)
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : `Could not load symbol ${id}`,
      )
    }
  }

  /**
   * Right-click → Add part set: Part # + DESC + Customer as three text fields.
   * Delete Customer (or any row) afterward if the label does not need it.
   */
  function addPartFieldSet(
    at: { x: number; y: number },
    pickAt?: { x: number; y: number },
  ) {
    const fields = createPartFieldSet(doc.size, at)
    setDoc((d) => ({ ...d, elements: [...d.elements, ...fields] }))
    setSelectedIds(fields.map((el) => el.id))
    setEditFocusKey((k) => k + 1)
    setStatus(
      'Added Part set (Part # · DESC · Customer) — pick a part or delete what you do not need',
    )
    if (pickAt) {
      setCanvasPartPick({ x: pickAt.x, y: pickAt.y })
    }
  }

  /**
   * Never-repeat running number (default 7 → 0000001).
   * Change digit count in Edit selected → Running digits.
   */
  function addRunningSerial(at?: { x: number; y: number }) {
    const el = createRunningSerialTextAt(doc.size, at)
    setDoc((d) => {
      const serial =
        d.serial ??
        defaultSerialConfig({
          start:
            peekDocNextSerial({ ...d, serial: defaultSerialConfig() }) ?? 1,
        })
      const preview = formatSerialValue(serial, serial.start)
      return {
        ...d,
        serial,
        sampleData: { ...d.sampleData, [serial.field]: preview },
        elements: [...d.elements, el],
      }
    })
    setSelectedIds([el.id])
    setEditFocusKey((k) => k + 1)
    setStatus('Added {{serial}} — set Running digits on the right')
  }

  /** Place planned assets stacked on the label — one element per word/barcode. */
  function placeDetectedAssets(assets: DetectedAsset[]) {
    if (!assets.length) return
    const created: LabelElement[] = []
    const startX = scanPlacement?.x ?? 3
    let y = scanPlacement?.y ?? 3
    const gap = 1.5
    for (const asset of assets) {
      if (asset.kind === 'text') {
        const el = createElementAt('text', doc.size)
        if (el.type !== 'text') continue
        el.value = asset.value
        // Hug the glyphs so Konva never gets a fixed width that can clip a
        // short word (same contract as the single-line text paint path).
        const natural = measureTextBox(asset.value, el.fontSize, {
          fontFamily: el.fontFamily,
          bold: el.bold,
          italic: el.italic,
        })
        el.w = Math.max(4, natural.w + TEXT_BOX_PAD_MM * 2)
        el.h = Math.max(el.fontSize * 1.2, natural.h + TEXT_BOX_PAD_MM * 2)
        el.x = Math.min(startX, Math.max(1, doc.size.w - el.w - 1))
        el.y = Math.min(y, Math.max(1, doc.size.h - el.h - 1))
        created.push(el)
        y = el.y + el.h + gap
      } else {
        const el = createElementAt('barcode', doc.size)
        if (el.type !== 'barcode') continue
        el.x = Math.min(startX, Math.max(1, doc.size.w - el.w - 1))
        el.y = Math.min(y, Math.max(1, doc.size.h - el.h - 1))
        el.value = asset.value
        el.symbology = coerceSymbologyForValue(asset.value, asset.symbology)
        el.w = Math.min(el.w, doc.size.w - 6)
        el.humanReadable = true
        created.push(el)
        y = el.y + el.h + gap
      }
    }
    setDoc((d) => ({ ...d, elements: [...d.elements, ...created] }))
    setSelectedIds(created.map((e) => e.id))
    setEditFocusKey((k) => k + 1)
    const summary = assets
      .map((a) =>
        a.kind === 'barcode' ? `barcode (${a.symbology})` : 'text',
      )
      .join(' + ')
    setStatus(
      `Created ${summary} from scan — Undo (⌘Z) if wrong`,
    )
  }

  function selectElement(
    id: string | null,
    opts?: { additive?: boolean },
  ) {
    setCanvasMenu(null)
    if (id === null) {
      setSelectedIds([])
      return
    }
    if (opts?.additive) {
      setSelectedIds((prev) =>
        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
      )
      setStatus('Multi-select — Shift+click to add/remove · Delete removes all')
      return
    }
    // No-op if already the sole selection — avoids a re-render mid-drag that
    // used to yank barcodes back to their previous position.
    if (selectedIds.length === 1 && selectedIds[0] === id) return
    setSelectedIds([id])
    setStatus('Editing selection — change values on the right')
  }

  function selectElementsInBox(ids: string[], opts?: { additive?: boolean }) {
    setCanvasMenu(null)
    const visible = ids.filter((id) => doc.elements.some((e) => e.id === id))
    if (!visible.length) {
      if (!opts?.additive) setSelectedIds([])
      return
    }
    if (opts?.additive) {
      setSelectedIds((prev) => {
        const set = new Set(prev)
        for (const id of visible) {
          if (set.has(id)) set.delete(id)
          else set.add(id)
        }
        return [...set]
      })
      setStatus(
        `Marquee — ${visible.length} in box · Shift adds/toggles · Delete removes all`,
      )
      return
    }
    setSelectedIds(visible)
    setStatus(
      visible.length > 1
        ? `Selected ${visible.length} — drag together or align from toolbar`
        : 'Editing selection — change values on the right',
    )
  }

  /** Select and focus Inspector value field (layers list, click-to-edit). */
  function selectAndEdit(id: string, opts?: { additive?: boolean }) {
    selectElement(id, opts)
    if (!opts?.additive) {
      setEditFocusKey((k) => k + 1)
      setStatus('Editing selection — type to update live')
    }
  }

  function requestEditFocus(id: string) {
    setSelectedIds([id])
    setEditFocusKey((k) => k + 1)
    setStatus('Editing selection — type to update live')
  }

  function activateElement(id: string) {
    setSelectedIds([id])
    const el = doc.elements.find((e) => e.id === id)
    if (el?.type === 'barcode') {
      setBarcodePickerMode('edit')
      setBarcodePickerOpen(true)
      setStatus('Choose barcode type')
    } else if (el?.type === 'image') {
      setStatus('Use Replace image on the right')
    } else {
      setStatus('Edit values on the right')
    }
  }

  function copySelected(id?: string | null) {
    setPhotoCrop(null)
    const ids =
      id && !selectedIds.includes(id) ? [id] : selectedIds.length ? selectedIds : id ? [id] : []
    const els = ids
      .map((i) => doc.elements.find((e) => e.id === i))
      .filter((e): e is LabelElement => Boolean(e))
    if (!els.length) return
    setClipboard(structuredClone(els))
    const images = els.filter((e) => e.type === 'image' && e.src).length
    const knownSrcs = new Set((doc.photos ?? []).map((p) => p.src))
    const hasNewPhoto = els.some(
      (e) => e.type === 'image' && e.src && !knownSrcs.has(e.src),
    )
    if (hasNewPhoto) {
      // Photos become reusable assets of this template (Build → Template photos).
      setDoc((d) => withPhotoAssets(d, els))
    }
    setStatus(
      els.length > 1
        ? `Copied ${els.length} objects${images ? ` (${images} photo${images > 1 ? 's' : ''} saved to Template photos)` : ''}`
        : els[0]?.type === 'image'
          ? 'Copied photo — saved to Template photos · Paste (⌘V) any time'
          : 'Copied',
    )
  }

  /** Cut = copy then delete selection (images keep src on the clipboard). */
  function cutSelected(id?: string | null) {
    setPhotoCrop(null)
    const ids =
      id && !selectedIds.includes(id) ? [id] : selectedIds.length ? selectedIds : id ? [id] : []
    const els = ids
      .map((i) => doc.elements.find((e) => e.id === i))
      .filter((e): e is LabelElement => Boolean(e))
    if (!els.length) return
    setClipboard(structuredClone(els))
    const remove = new Set(els.map((e) => e.id))
    setDoc((d) => {
      // Cut photos stay with the template as assets — paste them back any time.
      const next = withPhotoAssets(d, els)
      return {
        ...next,
        elements: next.elements.filter((e) => !remove.has(e.id)),
      }
    })
    setSelectedIds((cur) => cur.filter((x) => !remove.has(x)))
    const images = els.filter((e) => e.type === 'image' && e.src).length
    setStatus(
      images
        ? `Cut ${els.length > 1 ? `${els.length} objects` : 'photo'} — saved to Template photos · Paste (⌘V) to place again`
        : els.length > 1
          ? `Cut ${els.length} objects`
          : 'Cut',
    )
  }

  /** Enter crop mode: drag a rectangle on the photo (crop in place, or cut/copy). */
  function startPhotoCrop(
    mode: 'crop' | 'cut' | 'copy',
    elementId: string,
  ) {
    const el = doc.elements.find((e) => e.id === elementId)
    if (!el || el.type !== 'image' || !el.src) {
      setStatus('Select a photo first')
      return
    }
    setSelectedIds([elementId])
    setPhotoCrop({ mode, elementId })
    setStatus(
      mode === 'crop'
        ? 'Drag a box on the photo to crop · Esc cancels'
        : mode === 'cut'
          ? 'Drag a box on the photo to cut · Esc cancels'
          : 'Drag a box on the photo to copy · Esc cancels',
    )
  }

  /**
   * Apply the drawn box on a photo.
   * - crop: replace the image in place with only that region
   * - cut/copy: region → clipboard (+ cut punches a hole in the original)
   */
  async function applyPhotoCrop(info: {
    elementId: string
    mode: 'crop' | 'cut' | 'copy'
    rectMm: { x: number; y: number; w: number; h: number }
  }) {
    const el = doc.elements.find((e) => e.id === info.elementId)
    if (!el || el.type !== 'image' || !el.src) {
      setPhotoCrop(null)
      setStatus('Photo missing — crop cancelled')
      return
    }

    // Clamp the drawn box to the photo so the crop and the hole line up.
    const area = photoCropRect(
      { x: el.x, y: el.y, w: el.w, h: el.h },
      info.rectMm,
    )
    if (!area) {
      setPhotoCrop(null)
      setStatus('Crop cancelled — box too small')
      return
    }
    const { rect, norm } = area

    try {
      if (info.mode === 'crop') {
        const cropUrl = await cropImageNormToDataUrl(el.src, norm)
        const cropped: Extract<LabelElement, { type: 'image' }> = {
          ...el,
          src: cropUrl,
          x: rect.x,
          y: rect.y,
          w: rect.w,
          h: rect.h,
        }
        setDoc((d) => {
          const next = {
            ...d,
            elements: d.elements.map((e) =>
              e.id === info.elementId ? cropped : e,
            ),
          }
          return withPhotoAssets(next, [cropped])
        })
        setPhotoCrop(null)
        setStatus('Cropped photo')
        return
      }

      // Cut needs the punched-out original too; fall back to the plain crop
      // (original left intact) if the canvas cannot repaint it.
      let cropUrl: string
      let remainderUrl: string | null = null
      if (info.mode === 'cut') {
        try {
          const out = await cutImageRegion(el.src, norm, '#ffffff')
          cropUrl = out.crop
          remainderUrl = out.remainder
        } catch {
          cropUrl = await cropImageNormToDataUrl(el.src, norm)
        }
      } else {
        cropUrl = await cropImageNormToDataUrl(el.src, norm)
      }

      // Same mm box the user drew → the paste keeps the photo's scale/DPI.
      const cropped: Extract<LabelElement, { type: 'image' }> = {
        ...structuredClone(el),
        id: newId('el'),
        src: cropUrl,
        name: el.name ? `${el.name} crop` : 'Cropped photo',
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
      }

      const punched = remainderUrl
      setClipboard([structuredClone(cropped)])
      setDoc((d) => {
        const next = withPhotoAssets(d, [cropped])
        if (!punched) return next
        return {
          ...next,
          elements: next.elements.map((e) =>
            e.id === info.elementId && e.type === 'image'
              ? { ...e, src: punched }
              : e,
          ),
        }
      })
      setPhotoCrop(null)
      setStatus(
        info.mode === 'cut'
          ? 'Cut photo region — ⌘V to paste'
          : 'Copied photo region — ⌘V to paste',
      )
    } catch (err) {
      setPhotoCrop(null)
      setStatus(err instanceof Error ? err.message : 'Could not crop photo')
    }
  }

  function pasteElement(at?: { x: number; y: number }) {
    if (!clipboard.length) {
      setStatus('Clipboard empty')
      return
    }
    const freshList: LabelElement[] = []
    clipboard.forEach((src, i) => {
      const offset = at
        ? { x: at.x + i * 2, y: at.y + i * 2 }
        : undefined
      const base = offset
        ? (() => {
            const el = createElementAt(src.type, doc.size, offset)
            return {
              ...structuredClone(src),
              id: el.id,
              x: el.x,
              y: el.y,
            } as LabelElement
          })()
        : duplicateElement(src, doc.size, 4)
      freshList.push(base)
    })
    setDoc((d) => ({ ...d, elements: [...d.elements, ...freshList] }))
    setSelectedIds(freshList.map((e) => e.id))
    setStatus(
      at
        ? `Pasted ${freshList.length} at cursor`
        : `Pasted ${freshList.length}`,
    )
  }

  /** Place a saved Template photo back on the label (gallery click / Paste photo). */
  function placePhoto(photo: TemplatePhoto, at?: { x: number; y: number }) {
    const el = createElementAt('image', doc.size, at)
    if (el.type !== 'image') return
    el.src = photo.src
    if (photo.name) el.name = photo.name
    if (photo.w) el.w = photo.w
    if (photo.h) el.h = photo.h
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }))
    setSelectedIds([el.id])
    setStatus(`Placed photo “${photo.name || 'photo'}” — drag to position`)
  }

  function removePhoto(id: string) {
    setDoc((d) => ({
      ...d,
      photos: (d.photos ?? []).filter((p) => p.id !== id),
    }))
    setStatus('Removed from Template photos (placed copies stay on the label)')
  }

  /** Paste a photo: clipboard image first, else the latest Template photo. */
  function pastePhoto(at?: { x: number; y: number }) {
    const clipImages = clipboard.filter(
      (e): e is Extract<LabelElement, { type: 'image' }> =>
        e.type === 'image' && Boolean(e.src),
    )
    if (clipImages.length) {
      const fresh = clipImages.map((src, i) => {
        const el = createElementAt('image', doc.size, at && {
          x: at.x + i * 2,
          y: at.y + i * 2,
        })
        return at
          ? ({ ...structuredClone(src), id: el.id, x: el.x, y: el.y } as LabelElement)
          : duplicateElement(src, doc.size, 4)
      })
      setDoc((d) => ({ ...d, elements: [...d.elements, ...fresh] }))
      setSelectedIds(fresh.map((e) => e.id))
      setStatus(
        fresh.length > 1 ? `Pasted ${fresh.length} photos` : 'Pasted photo',
      )
      return
    }
    const latest = doc.photos?.[doc.photos.length - 1]
    if (latest) {
      placePhoto(latest, at)
      return
    }
    setStatus('No photo yet — right-click an image and Cut/Copy photo first')
  }

  /** Clipboard elements first; else cut/copied / Template photo. */
  function paste(at?: { x: number; y: number }) {
    if (clipboard.length) {
      pasteElement(at)
      return
    }
    pastePhoto(at)
  }

  /** First image src from selection, then clipboard (after copy/cut). */
  function imageSrcForConvert(
    preferId?: string | null,
  ): string | undefined {
    if (preferId) {
      const hit = doc.elements.find((e) => e.id === preferId)
      if (hit?.type === 'image' && hit.src) return hit.src
    }
    const selectedImage = selectedIds
      .map((i) => doc.elements.find((e) => e.id === i))
      .find((e): e is Extract<LabelElement, { type: 'image' }> =>
        Boolean(e && e.type === 'image' && e.src),
      )
    if (selectedImage?.src) return selectedImage.src
    const clipImage = clipboard.find(
      (e): e is Extract<LabelElement, { type: 'image' }> =>
        e.type === 'image' && Boolean(e.src),
    )
    return clipImage?.src || undefined
  }

  function openConvertImage(opts?: {
    elementId?: string | null
    at?: { x: number; y: number }
  }) {
    const src = imageSrcForConvert(opts?.elementId)
    if (!src) {
      setStatus(
        'Select or copy/cut an image first, then Convert image (OCR)…',
      )
      return
    }
    setScanInitialImage(src)
    setScanPlacement(opts?.at)
    setScanOpen(true)
    setStatus('Smart OCR Convert — pick text/barcodes to place')
  }

  function duplicateSelected(id?: string | null) {
    const ids =
      id && !selectedIds.includes(id) ? [id] : selectedIds.length ? selectedIds : id ? [id] : []
    const els = ids
      .map((i) => doc.elements.find((e) => e.id === i))
      .filter((e): e is LabelElement => Boolean(e))
    if (!els.length) return
    const copies = els.map((el) => duplicateElement(el, doc.size, 4))
    setDoc((d) => ({ ...d, elements: [...d.elements, ...copies] }))
    setSelectedIds(copies.map((e) => e.id))
    setClipboard(structuredClone(els))
    setStatus(copies.length > 1 ? `Duplicated ${copies.length}` : 'Duplicated')
  }

  function openBarcodePickerEdit() {
    setBarcodePickerMode('edit')
    setBarcodePickerOpen(true)
  }

  function handleBarcodePicked(
    symbology: BarcodeSymbology,
    option: BarcodeOption,
  ) {
    setBarcodePickerOpen(false)
    if (barcodePickerMode === 'edit' && selected?.type === 'barcode') {
      const sized = defaultBarcodeSizeMm(symbology, doc.size)
      const size = squareBarcodeSize(symbology, sized.w, sized.h)
      const patch: Partial<LabelElement> = {
        symbology,
        humanReadable: option.humanReadable !== false,
        ...size,
      }
      // Retail / GS1 need a valid sample — keep {{sku}} on Code128 Part labels.
      if (barcodeValueNeedsSample(symbology, selected.value)) {
        patch.value = option.sample
      }
      updateElement(selected.id, patch)
      setEditFocusKey((k) => k + 1)
      setStatus(`Symbology: ${option.label}`)
      return
    }
    const el = createElementAt('barcode', doc.size)
    if (el.type === 'barcode') {
      el.symbology = symbology
      el.humanReadable = option.humanReadable !== false
      const sized = defaultBarcodeSizeMm(symbology, doc.size)
      const size = squareBarcodeSize(symbology, sized.w, sized.h)
      el.w = size.w
      el.h = size.h
      el.value = barcodeValueNeedsSample(symbology, el.value)
        ? option.sample
        : el.value
    }
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }))
    setSelectedIds([el.id])
    setEditFocusKey((k) => k + 1)
    setStatus(`Added barcode: ${option.label}`)
  }

  function deleteSelected(id?: string | null) {
    const ids =
      id && !selectedIds.includes(id)
        ? [id]
        : selectedIds.length
          ? selectedIds
          : id
            ? [id]
            : []
    if (!ids.length) return
    const remove = new Set(ids)
    setDoc((d) => ({
      ...d,
      elements: d.elements.filter((e) => !remove.has(e.id)),
    }))
    setSelectedIds((cur) => cur.filter((x) => !remove.has(x)))
    setStatus(ids.length > 1 ? `Deleted ${ids.length} objects` : 'Deleted')
  }

  function alignSelection(mode: AlignMode) {
    if (selectedIds.length < 1) return
    setDoc((d) => alignElements(d, selectedIds, mode))
    setStatus(
      selectedIds.length >= 2
        ? 'Aligned to selection'
        : 'Aligned to label',
    )
  }

  function insertField(field: string) {
    if (!selected || (selected.type !== 'text' && selected.type !== 'barcode')) {
      setStatus('Select a text or barcode element to insert a field')
      setLeftTab('data')
      return
    }
    const token = `{{${field}}}`
    const next =
      selected.value.length === 0 ? token : `${selected.value}${token}`
    updateElement(selected.id, { value: next })
    setStatus(`Inserted ${token}`)
  }

  /** Part picker → chosen columns appear on the canvas (DESC always follows Part#). */
  function applyPartToLabel(part: MasterPart, columns?: PartApplyColumn[]) {
    if (!part.part.trim()) {
      setStatus('That row has no Part # — nothing changed')
      return
    }
    const cols = new Set<PartApplyColumn>(
      columns?.length
        ? columns
        : ['part', 'description', 'customer'],
    )
    // Shop rule: Part # pick always refreshes DESC + Customer from master.
    if (part.description.trim()) cols.add('description')
    if (part.customer.trim()) cols.add('customer')
    const colList = [...cols]
    const fields = partToSampleFields(part, colList)
    // Functional update so a stale `doc` cannot wipe the current canvas.
    setDoc((d) => {
      const next = applyPartToDocument(d, part, { columns: colList })
      setPreviewData({
        ...buildRowData(next, undefined, 0),
        ...fields,
      })
      return next
    })
    const bits = [
      colList.includes('part') ? part.part : null,
      part.description || null,
      colList.includes('customer') && part.customer ? part.customer : null,
    ].filter(Boolean)
    setStatus(
      bits.length
        ? `${bits.join(' · ')} → canvas`
        : `Part ${part.part} on label`,
    )
  }

  function handleUndo() {
    setHistory((h) => {
      if (!canUndo(h)) return h
      const next = undo(h)
      setPreviewData((prev) => buildRowData(next.present, prev, 0))
      setStatus('Undo')
      return next
    })
  }

  function handleRedo() {
    setHistory((h) => {
      if (!canRedo(h)) return h
      const next = redo(h)
      setPreviewData((prev) => buildRowData(next.present, prev, 0))
      setStatus('Redo')
      return next
    })
  }

  function bumpZoom(delta: number) {
    setZoom((manual) => {
      const base = manual ?? effectiveZoom
      return Math.min(
        ZOOM_MAX,
        Math.max(ZOOM_MIN, Math.round((base + delta) * 100) / 100),
      )
    })
  }

  function changeTheme(next: RamkoTheme) {
    setTheme(next)
    setThemeState(next)
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey
      const target = e.target as HTMLElement | null
      const canvasEdit = Boolean(
        target?.closest?.('[data-ramko-canvas-edit="1"]'),
      )
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      // Canvas inline editor: Delete removes the object; Backspace only does
      // when the field is empty so normal typing still works.
      if (canvasEdit && (e.key === 'Delete' || e.key === 'Backspace')) {
        const field = target as HTMLInputElement | HTMLTextAreaElement
        const empty = !('value' in field) || field.value.length === 0
        if (e.key === 'Delete' || empty) {
          e.preventDefault()
          if (selectedIds.length) deleteSelected()
          return
        }
      }
      const isArrow =
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      // Inspector/form focus used to swallow arrows. With a canvas selection,
      // arrows always nudge (inline canvas text edit still keeps caret keys).
      if (typing && !(isArrow && selectedIds.length && !canvasEdit)) return
      if (mod && e.key === 'z' && !e.shiftKey) {
        e.preventDefault()
        handleUndo()
        return
      }
      if (mod && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault()
        handleRedo()
        return
      }
      if (mod && e.key === 'a') {
        e.preventDefault()
        // Skip full-bleed label outline — it's chrome, not a content object.
        const ids = doc.elements
          .filter((el) => !isFullBleedBorder(el, doc.size))
          .map((el) => el.id)
        setSelectedIds(ids)
        setStatus(
          ids.length
            ? `Selected all (${ids.length}) — drag empty area for marquee`
            : 'Nothing to select',
        )
        return
      }
      if (mod && e.key === 'c') {
        e.preventDefault()
        copySelected()
        return
      }
      if (mod && e.key === 'x') {
        e.preventDefault()
        cutSelected()
        return
      }
      if (mod && e.key === 'v') {
        e.preventDefault()
        paste(pasteAtRef.current ?? undefined)
        return
      }
      if (mod && e.key === 'd') {
        e.preventDefault()
        duplicateSelected()
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length) {
        e.preventDefault()
        deleteSelected()
      }
      if (selectedIds.length && isArrow) {
        e.preventDefault()
        // 1 mm nudge; Shift = 0.1 mm fine. Hold key → browser key-repeat keeps moving.
        const step = e.shiftKey ? 0.1 : 1
        const dx =
          e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy =
          e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        nudgeSelected(dx, dy, { record: !e.repeat })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, selected, clipboard, doc.elements])

  async function handleExportPng() {
    try {
      setBusy(true)
      setStatus('Exporting PNG…')
      const blob = await exportPng(doc, previewData)
      const saved = await saveBlob(blob, `${slug(doc.name)}.png`)
      setStatus(
        saved.via === 'share'
          ? `PNG saved → ${saved.path}`
          : 'PNG downloaded (share unreachable — check Vite/dev server)',
      )
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'PNG export failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleExportPdf() {
    try {
      setBusy(true)
      setStatus('Exporting PDF…')
      const blob = await exportPdf(doc, previewData)
      const saved = await saveBlob(blob, `${slug(doc.name)}.pdf`)
      setStatus(
        saved.via === 'share'
          ? `PDF saved → ${saved.path}`
          : 'PDF downloaded (share unreachable — check Vite/dev server)',
      )
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'PDF export failed')
    } finally {
      setBusy(false)
    }
  }

  function openSaveDialog(mode: SaveTemplateMode = 'save') {
    if (!can(session, 'design')) {
      setStatus('No design permission — sign in as designer/admin (Govern)')
      audit('permission_denied', 'save blocked')
      return
    }
    setSaveDialogMode(mode)
    setSaveDialogOpen(true)
  }

  async function handleSaveJsonConfirm(opts: {
    filename: string
    sizeFolder: string
    labelName: string
    publishControlled: boolean
    saveAs: boolean
  }) {
    if (!can(session, 'design')) {
      setStatus('No design permission — sign in as designer/admin (Govern)')
      audit('permission_denied', 'save blocked')
      return
    }

    const withTimeout = <T,>(p: Promise<T>, ms: number, label: string) =>
      Promise.race([
        p,
        new Promise<T>((_, reject) =>
          window.setTimeout(() => reject(new Error(`${label} timed out`)), ms),
        ),
      ])

    // Dialog already closed on click — keep status bar as progress.
    setSaveDialogOpen(false)
    setBusy(true)
    setStatus(opts.saveAs ? 'Saving as new template…' : 'Saving template…')
    try {
      const relPath = `templates/${opts.sizeFolder}/${opts.filename}`
      const libraryId = opts.saveAs
        ? libraryIdFromImportPath(relPath)
        : activeSource?.templateId || libraryIdFromImportPath(relPath)
      const folder = ensureTemplateFolder(opts.sizeFolder)

      // Snapshot current doc — async work must not read a later canvas edit.
      const snapshot = doc
      let docToSave: LabelDocument = {
        ...snapshot,
        name: opts.labelName.trim() || snapshot.name,
        serial: snapshot.serial
          ? {
              ...snapshot.serial,
              start: opts.saveAs ? 1 : snapshot.serial.start,
            }
          : undefined,
      }

      // Optional serial floor (best-effort, short timeout).
      if (docToSave.serial && !opts.saveAs) {
        let floor = Math.floor(docToSave.serial.start)
        try {
          const res = await withTimeout(
            fetch(
              `/__ramko/templates/file?path=${encodeURIComponent(relPath)}`,
              {
                cache: 'no-store',
                signal:
                  typeof AbortSignal !== 'undefined' &&
                  typeof AbortSignal.timeout === 'function'
                    ? AbortSignal.timeout(2000)
                    : undefined,
              },
            ),
            2500,
            'Read existing template',
          )
          if (res.ok) {
            const body = (await res.json()) as { ok?: boolean; text?: string }
            if (body.ok && body.text) {
              const prev = JSON.parse(body.text) as LabelDocument
              floor = Math.max(
                floor,
                Math.floor(Number(prev.serial?.start) || 0),
              )
            }
          }
        } catch {
          /* optional */
        }
        if (activeSource?.controlled || opts.publishControlled) {
          try {
            const { fetchCloudNext } = await import('./lib/cloudSerials')
            const id = counterIdForDoc(docToSave)
            if (id) {
              const cloudNext = await withTimeout(
                fetchCloudNext(id, floor),
                2500,
                'Cloud serial',
              )
              floor = Math.max(floor, cloudNext)
            }
          } catch {
            /* optional */
          }
        }
        docToSave = {
          ...docToSave,
          serial: { ...docToSave.serial, start: floor },
        }
      }

      docToSave = withSerialSampleData(docToSave)

      const blob = new Blob([JSON.stringify(docToSave, null, 2)], {
        type: 'application/json',
      })
      const saved = await withTimeout(
        saveBlob(blob, opts.filename, {
          category: 'templates',
          subfolder: opts.sizeFolder,
        }),
        10000,
        'Save to share',
      )
      audit(
        opts.saveAs ? 'save_as_template' : 'save_template',
        `${docToSave.name} · ${opts.sizeFolder}`,
      )

      setHistory((h) => commit(h, docToSave, { record: false }))
      setPreviewData((prev) => buildRowData(docToSave, prev, 0))

      if (!opts.publishControlled) {
        upsertLibraryTemplate(
          libraryId,
          docToSave,
          session.name,
          opts.saveAs
            ? `Saved as new · ${relPath}`
            : `Saved to share · ${relPath}`,
          folder,
          { skipRelayMirror: true },
        )
      }
      // Always refresh Design left rail from the FS01 size folder we just wrote.
      setLibraryEpoch((n) => n + 1)
      setLeftTab('design')
      void import('./lib/fs01TemplateSync').then(({ revealShareFolders }) => {
        revealShareFolders([opts.sizeFolder])
      })

      setActiveSource({
        templateId: libraryId,
        controlled: Boolean(opts.publishControlled && docToSave.serial),
        mode: 'edit',
      })

      let controlledNote = docToSave.serial
        ? ` · next serial ${docToSave.serial.start}`
        : ''
      if (opts.publishControlled) {
        if (!docToSave.serial) {
          setStatus(
            (saved.via === 'share'
              ? `Template saved → ${saved.path}`
              : 'Template downloaded') +
              ' — Controlled skipped (turn on Auto-increment)',
          )
          return
        }
        const cfg = loadRelayConfig()
        if (!isRelayConfigured(cfg)) {
          setStatus(
            (saved.via === 'share'
              ? `Template saved → ${saved.path}`
              : 'Template downloaded') +
              ' — Controlled skipped (set Master server URL)',
          )
          return
        }
        setStatus('Publishing Controlled serials…')
        const masterSource = {
          enabled: true as const,
          counterId: counterIdForDoc(docToSave) ?? undefined,
          serialField: docToSave.serial.field,
          createdAt: new Date().toISOString(),
          createdBy: session.name,
        }
        const entry = checkInTemplate(
          docToSave,
          session.name,
          opts.saveAs
            ? `Saved as new + Controlled · ${relPath}`
            : `Saved to share + Controlled · ${relPath}`,
          libraryId,
          folder,
          masterSource,
        )
        const next = docToSave.serial.start
        try {
          await withTimeout(
            syncLibraryEntry(entry, masterSource),
            8000,
            'Master upload',
          )
          setLibraryEpoch((n) => n + 1)
          controlledNote = ` · published Controlled (next serial ${next})`
        } catch (err) {
          controlledNote = ` · file saved, but Controlled publish failed: ${
            err instanceof Error ? err.message : 'master unavailable'
          }`
        }
      }

      setStatus(
        (saved.via === 'share'
          ? opts.saveAs
            ? `Saved as “${docToSave.name}” → ${saved.path}`
            : `Template saved → ${saved.path}`
          : 'Template downloaded (share unreachable — check Vite/dev server)') +
          controlledNote,
      )
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
      setSaveDialogOpen(false)
    }
  }

  function applyImported(result: ImportResult) {
    const { doc: imported, warnings, format } = result
    setHistory(createHistory(imported))
    setSelectedIds([])
    setPreviewData(buildRowData(imported, undefined, 0))
    const warn = summarizeImportWarnings(warnings)
    audit('import', `${format}: ${imported.name}`)
    setStatus(
      warn
        ? `Imported (${format}): “${imported.name}” — ${warn}`
        : `Loaded “${imported.name}” (${format})`,
    )
  }

  async function handleImportFile(file: File) {
    try {
      setBusy(true)
      const prepared = await prepareImport(file)
      if (prepared.kind === 'pick') {
        setImportPick({
          zipName: prepared.zipName,
          items: prepared.items,
          load: prepared.load,
        })
        setStatus(
          `Zip has ${prepared.items.length} labels — choose one, or save all as Ramko templates`,
        )
        return
      }
      applyImported(prepared.result)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleImportPick(path: string) {
    if (!importPick) return
    try {
      setBusy(true)
      const result = await importPick.load(path)
      setImportPick(null)
      applyImported(result)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  async function savePreparedAsTemplates(
    packName: string,
    items: ImportPickItem[],
    load: (path: string) => Promise<ImportResult>,
    folder?: TemplateFolder,
    foldersFromZipPaths = false,
  ) {
    const { saved, updated, failed, total, folderNames } =
      await importAllAsLibraryTemplates(items, load, {
        author: session.name,
        packName,
        folder,
        foldersFromZipPaths,
        onProgress: (done, count, path) => {
          if (done < count && path) {
            setStatus(`Saving templates… ${done + 1}/${count}`)
          }
        },
      })
    setImportPick(null)
    const failNote = failed.length > 0 ? ` · ${failed.length} failed` : ''
    audit(
      'import',
      `pack→templates: ${packName} (+${saved} ~${updated}${failNote})`,
    )
    const where =
      folderNames.length > 0
        ? folderNames.join(', ')
        : (folder?.name ?? 'My template folders')
    setStatus(
      `Saved ${saved + updated} of ${total} labels as Ramko templates` +
        (updated ? ` (${updated} updated)` : '') +
        failNote +
        ` — see Build → Templates → ${where}`,
    )
    setLeftTab('design')
    setTemplateModal(true)
  }

  async function handleImportAllAsTemplates() {
    if (!importPick) return
    try {
      setBusy(true)
      await savePreparedAsTemplates(
        importPick.zipName,
        importPick.items,
        importPick.load,
        undefined,
        true,
      )
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not save templates')
    } finally {
      setBusy(false)
    }
  }

  /** From Templates empty state / Govern: pick zip → save all as library templates. */
  async function handleImportBartenderZipAsTemplates(file: File, folder?: TemplateFolder) {
    try {
      setBusy(true)
      const prepared = await prepareImport(file)
      if (prepared.kind === 'single') {
        await savePreparedAsTemplates(
          file.name,
          [
            {
              path: file.name,
              name: file.name,
              format: prepared.result.format,
              labelWidthMm: prepared.result.doc.size.w,
              labelHeightMm: prepared.result.doc.size.h,
            },
          ],
          async () => prepared.result,
          folder,
          false,
        )
        return
      }
      // Explicit "Import here…" keeps one folder; otherwise mirror the zip's size folders.
      const foldersFromZipPaths =
        !folder && prepared.items.some((item) => sizeFolderFromZipPath(item.path))
      await savePreparedAsTemplates(
        prepared.zipName,
        prepared.items,
        prepared.load,
        foldersFromZipPaths ? undefined : folder,
        foldersFromZipPaths,
      )
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  const hasSelection = selectedIds.length > 0
  const zoomPct = Math.round((zoom ?? effectiveZoom) * 100)
  const selectionLabel =
    selectedIds.length > 1
      ? `${selectedIds.length} selected`
      : selected
        ? selected.type === 'barcode'
          ? labelForSymbology(selected.symbology)
          : selected.type === 'rect'
            ? 'Box'
            : selected.type
        : undefined
  const canConvertImage = Boolean(imageSrcForConvert())
  const menuEl = canvasMenu?.elementId
    ? (doc.elements.find((e) => e.id === canvasMenu.elementId) ?? null)
    : null
  const menuIsPhoto = menuEl?.type === 'image' && Boolean(menuEl.src)
  const canPaste = clipboard.length > 0 || Boolean(doc.photos?.length)

  if (needsLogin) {
    return <LoginGate onLoggedIn={handleLoggedIn} />
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img
            className="brand-logo"
            src="/assets/ramko-logo.png"
            alt="RAMKO"
          />
          <div>
            <h1>Ramko Track</h1>
            <p>Barcode labels · templates · print</p>
          </div>
        </div>

        <div className="topbar-meta">
          <span className="doc-chip" title="Current label">
            {doc.name}
          </span>
          <span className="doc-chip muted">
            {doc.size.w.toFixed(1)}×{doc.size.h.toFixed(1)} mm ·{' '}
            {doc.size.w >= doc.size.h ? 'landscape' : 'portrait'} · {doc.dpi} DPI
          </span>
        </div>

        <div className="topbar-actions">
          <ReportBugButton
            context={{
              user: sessionRaw?.name,
              role: sessionRaw?.role,
              templateName: doc.name,
              templateId: activeSource?.templateId ?? undefined,
              part: extractPartNumberFromDoc(doc) || undefined,
            }}
            onStatus={setStatus}
          />
          {isLockEnabled() && sessionRaw && (
            <div className="topbar-session">
              <span
                className="doc-chip muted"
                title={`${sessionRaw.name} (${sessionRaw.role})`}
              >
                {sessionRaw.name}
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handleLogout}
              >
                Log out
              </button>
            </div>
          )}
          {can(session, 'research') && (
            <a
              className="btn btn-outline btn-sm"
              href={auditSheetUrl()}
              target="_blank"
              rel="noopener noreferrer"
              title="Open MasterDataBaseGH print log (PrintTrace / Users)"
            >
              Open print log Sheet
            </a>
          )}
          {can(session, 'design') && (
            <>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setTemplateModal(true)}
              >
                New
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => openSaveDialog('save')}
                title="Overwrite this template on the share"
              >
                Save
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => openSaveDialog('saveAs')}
                title="Copy this layout as a new template (keeps the original)"
              >
                Save as
              </button>
            </>
          )}
          {printOnlyUser && (
            <span className="doc-chip muted" title="Print portal">
              Print only
            </span>
          )}
          <div className="segmented" role="group" aria-label="Theme">
            {(['light', 'brand'] as const).map((t) => (
              <button
                key={t}
                type="button"
                data-theme-set={t}
                aria-pressed={theme === t}
                onClick={() => changeTheme(t)}
              >
                {t === 'light' ? 'Light' : 'Brand'}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main
        className={`workspace three${
          leftTab === 'data' || leftTab === 'govern' ? ' rail-wide' : ''
        }${showFileGallery ? ' file-browser-mode' : ''}`}
      >
        <aside className="panel left-rail">
          <div
            className="left-tabs segmented"
            role="tablist"
            aria-label="Left panel"
          >
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'design'}
              aria-pressed={leftTab === 'design'}
              onClick={() => {
                setLeftTab('design')
                setLibraryBrowse(true)
              }}
            >
              {printOnlyUser ? 'Labels' : 'Build'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'data'}
              aria-pressed={leftTab === 'data'}
              onClick={() => setLeftTab('data')}
            >
              Data &amp; Print
            </button>
            {can(session, 'govern') && (
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === 'govern'}
                aria-pressed={leftTab === 'govern'}
                onClick={() => setLeftTab('govern')}
              >
                Govern
              </button>
            )}
          </div>

          {leftTab === 'design' ? (
            <div className="left-tab-body left-tab-body-build">
              {showFileGallery ? (
                <FileGallery
                  activeName={doc.name}
                  activeTemplateId={activeSource?.templateId ?? null}
                  activeThumbDoc={doc}
                  onPickLibrary={(d, entry) => pickLibraryEntry(entry, d)}
                  onSyncFs01={handleSyncFs01}
                  libraryEpoch={libraryEpoch}
                  homeKey={galleryHomeKey}
                  startAtHome={printOnlyUser}
                  onOpenEditor={
                    printOnlyUser
                      ? undefined
                      : () => setLibraryBrowse(false)
                  }
                />
              ) : (
              <TemplateGallery
                variant="folders"
                activeName={doc.name}
                activeTemplateId={activeSource?.templateId ?? null}
                activeThumbDoc={doc}
                onPick={
                  printOnlyUser
                    ? () => undefined
                    : applyTemplate
                }
                onCreateCustom={
                  printOnlyUser
                    ? () => undefined
                    : (d) =>
                        applyCustomDocument(
                          d,
                          `Custom ${d.size.w}×${d.size.h} mm — add barcodes, text, and boxes`,
                        )
                }
                onPickLibrary={(d, entry) => pickLibraryEntry(entry, d)}
                onNewLabelInFolder={
                  printOnlyUser ? undefined : createBlankLabelInFolder
                }
                onImportBartenderZip={
                  printOnlyUser
                    ? undefined
                    : (file, folder) =>
                        void handleImportBartenderZipAsTemplates(file, folder)
                }
                onReloadDefaultPack={
                  printOnlyUser ? undefined : handleReloadDefaultPack
                }
                onSyncFs01={handleSyncFs01}
                importBusy={busy}
                libraryEpoch={libraryEpoch}
              />
              )}
            </div>
          ) : leftTab === 'data' ? (
            <div className="left-tab-body">
              <BatchPrintPanel
                doc={doc}
                controlled={Boolean(activeSource?.controlled)}
                sourceTemplateId={activeSource?.templateId ?? null}
                printLockOk={
                  !PRINT_LOCK_ENABLED ||
                  !activeSource?.templateId ||
                  Boolean(activeSource.printLockOk)
                }
                printLockedBy={
                  PRINT_LOCK_ENABLED
                    ? (activeSource?.printLockedBy ?? null)
                    : null
                }
                printSessionId={
                  PRINT_LOCK_ENABLED
                    ? (activeSource?.printSessionId ?? null)
                    : null
                }
                pendingPrintRequest={
                  PRINT_LOCK_ENABLED &&
                  activeSource?.printLockOk &&
                  isRequestPending(printLock) &&
                  printLock?.request &&
                  printLock.request.sessionId !== activeSource.printSessionId
                    ? printRequesterLabel(printLock.request)
                    : null
                }
                printRequestSent={PRINT_LOCK_ENABLED && printRequestSent}
                onRequestPrintAccess={
                  PRINT_LOCK_ENABLED
                    ? () => void handleRequestPrintAccess()
                    : undefined
                }
                onCancelPrintRequest={
                  PRINT_LOCK_ENABLED
                    ? () => void handleCancelPrintRequest()
                    : undefined
                }
                onRespondPrintRequest={
                  PRINT_LOCK_ENABLED
                    ? (approve) => void handleRespondPrintRequest(approve)
                    : undefined
                }
                onDocChange={updateDoc}
                onStatus={setStatus}
                onInsertField={insertField}
                onPickPart={applyPartToLabel}
                externalRows={erpRows}
                onAudit={(action, detail, meta) => audit(action, detail, meta)}
                onAfterSuccessfulPrint={handleAutoSaveAfterPrint}
                onApplyBarcodeValue={(value) => {
                  if (selected?.type === 'barcode') {
                    updateElement(selected.id, { value })
                    setStatus('Applied GS1 string to barcode')
                  } else {
                    setStatus('Select a barcode first')
                    setLeftTab('design')
                  }
                }}
                onPreviewRow={(row) => {
                  if (row) setPreviewData(row)
                }}
              />
            </div>
          ) : (
            <div className="left-tab-body">
              <EnterprisePanel
                doc={doc}
                previewRow={previewData}
                session={session}
                activeSource={activeSource}
                onDocChange={updateDoc}
                onApplyBarcodeValue={(value) => {
                  if (selected?.type === 'barcode') {
                    updateElement(selected.id, { value })
                  } else {
                    setStatus('Select a barcode to apply UDI string')
                    setLeftTab('design')
                  }
                }}
                onLoadDoc={(d, source) => {
                  loadLibraryDoc(d, source ?? null)
                }}
                onErpRows={(rows) => {
                  setErpRows(rows)
                  setLeftTab('data')
                }}
                onUsePart={(part) => {
                  applyPartToLabel(part)
                  setLeftTab('design')
                }}
                onStatus={setStatus}
                onLogout={handleLogout}
              />
            </div>
          )}
        </aside>

        <section
          className={`canvas-column${
            leftTab === 'data' && !can(session, 'design')
              ? ' is-print-preview'
              : ''
          }`}
          aria-label={
            leftTab === 'data' && !can(session, 'design')
              ? 'Label preview'
              : 'Label canvas'
          }
        >
          {leftTab === 'data' && !can(session, 'design') && (
            <div className="print-preview-banner" role="status">
              Preview only — change values in the left panel, then Print
            </div>
          )}
          {leftTab === 'data' && can(session, 'design') && (
            <div className="print-preview-banner is-admin" role="status">
              Admin — you can still edit the label here. Operators see preview
              only.
            </div>
          )}
          {(leftTab !== 'data' || can(session, 'design')) && (
          <CanvasToolbar
            compact
            history={history}
            hasClipboard={canPaste}
            hasSelection={hasSelection}
            multiSelect={selectedIds.length >= 2}
            selectionLabel={selectionLabel}
            canConvertImage={canConvertImage}
            zoomPct={zoomPct}
            zoomMin={(zoom ?? effectiveZoom) <= ZOOM_MIN}
            zoomMax={(zoom ?? effectiveZoom) >= ZOOM_MAX}
            snapOn={snapOn}
            gridOn={gridOn}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onZoomOut={() => bumpZoom(-ZOOM_STEP)}
            onZoomIn={() => bumpZoom(ZOOM_STEP)}
            onZoomReset={() => setZoom(null)}
            onAddBarcode={() => {
              setBarcodePickerMode('add')
              setBarcodePickerOpen(true)
            }}
            onAdd={addElement}
            onScan={() => {
              setScanInitialImage(undefined)
              setScanPlacement(undefined)
              setScanOpen(true)
            }}
            onConvertImage={() => openConvertImage()}
            onPickBarcodeType={() => {
              setBarcodePickerMode(selected?.type === 'barcode' ? 'edit' : 'add')
              setBarcodePickerOpen(true)
            }}
            onCopy={() => copySelected()}
            onCut={() => cutSelected()}
            onDuplicate={duplicateSelected}
            onPaste={() => paste()}
            onDelete={deleteSelected}
            onAlign={alignSelection}
            onToggleSnap={() => setSnapOn((v) => !v)}
            onToggleGrid={() => setGridOn((v) => !v)}
            isLandscape={doc.size.w > doc.size.h}
            onRotateOrientation={() => {
              if (!can(session, 'design')) {
                setStatus('Sign in as admin to change label orientation')
                return
              }
              replaceDoc(rotateLabelOrientation(doc))
              setStatus(
                doc.size.w > doc.size.h
                  ? 'Rotated to portrait (swap W ↔ H)'
                  : 'Rotated to landscape (swap W ↔ H)',
              )
            }}
          />
          )}
          {leftTab === 'data' && !can(session, 'design') && (
            <div className="print-preview-zoom" role="group" aria-label="Zoom">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={(zoom ?? effectiveZoom) <= ZOOM_MIN}
                onClick={() => bumpZoom(-ZOOM_STEP)}
              >
                −
              </button>
              <span>{zoomPct}%</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={(zoom ?? effectiveZoom) >= ZOOM_MAX}
                onClick={() => bumpZoom(ZOOM_STEP)}
              >
                +
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setZoom(null)}
              >
                Fit
              </button>
            </div>
          )}
          <div className="canvas-stage">
            <LabelCanvas
              doc={doc}
              previewData={previewData}
              selectedIds={
                leftTab === 'data' && !can(session, 'design')
                  ? []
                  : selectedIds
              }
              snapMm={snapOn ? 1 : 0}
              showGrid={gridOn}
              showRulers={
                rulersOn && !(leftTab === 'data' && !can(session, 'design'))
              }
              zoom={zoom}
              onEffectiveZoom={setEffectiveZoom}
              editable={can(session, 'design')}
              onSelect={selectElement}
              onMarqueeSelect={selectElementsInBox}
              onEditFocus={requestEditFocus}
              onUpdateElement={updateElement}
              onUpdateElements={updateElements}
              onActivate={activateElement}
              onCanvasMenu={(info) => {
                pasteAtRef.current = { x: info.xMm, y: info.yMm }
                setCanvasMenu(info)
              }}
              onDeleteSelected={() => deleteSelected()}
              onStatus={setStatus}
              photoCrop={photoCrop}
              onPhotoCrop={(info) => {
                void applyPhotoCrop(info)
              }}
              onCancelPhotoCrop={() => {
                setPhotoCrop(null)
                setStatus('Crop cancelled')
              }}
            />
            {buildFloat === 'layers' && (
              <div className="build-float-panel" role="dialog" aria-label="Layers">
                <div className="build-float-head">
                  <h2>Layers</h2>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setBuildFloat(null)}
                  >
                    Close
                  </button>
                </div>
                <LayersPanel
                  elements={doc.elements}
                  selectedIds={selectedIds}
                  onSelect={selectAndEdit}
                  onAddBarcode={() => {
                    setBarcodePickerMode('add')
                    setBarcodePickerOpen(true)
                  }}
                  onAdd={addElement}
                />
              </div>
            )}
            {buildFloat === 'photos' && (
              <div className="build-float-panel" role="dialog" aria-label="Template photos">
                <div className="build-float-head">
                  <h2>Photos</h2>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setBuildFloat(null)}
                  >
                    Close
                  </button>
                </div>
                <TemplatePhotos
                  photos={doc.photos ?? []}
                  onPlace={(p) => placePhoto(p)}
                  onRemove={removePhoto}
                />
              </div>
            )}
          </div>
        </section>

        {(selected || docSettingsOpen) &&
          !(leftTab === 'data' && !can(session, 'design')) && (
          <Inspector
            doc={doc}
            selected={selected}
            selection={selectedElements}
            editFocusKey={editFocusKey}
            showDocSettings={docSettingsOpen || !selected}
            onCloseDocSettings={() => setDocSettingsOpen(false)}
            onDocChange={updateDoc}
            onReplaceDoc={replaceDoc}
            onElementChange={updateElement}
            onElementsChange={updateElements}
            onSampleDataChange={(key, value) => {
              const partKeys = new Set(['sku', 'part', 'Part#'])
              if (partKeys.has(key) && value.trim()) {
                const master = lookupCachedPart(value)
                if (master) {
                  applyPartToLabel(master, [
                    'part',
                    'description',
                    'customer',
                  ])
                  return
                }
              }
              setDoc((d) => {
                const next = {
                  ...d,
                  sampleData: { ...d.sampleData, [key]: value },
                }
                setPreviewData((prev) => ({ ...prev, [key]: value }))
                return next
              })
            }}
            onApplyPart={applyPartToLabel}
            onSampleDataRemove={(key) => {
              setDoc((d) => {
                const sampleData = { ...d.sampleData }
                delete sampleData[key]
                return { ...d, sampleData }
              })
              setPreviewData((prev) => {
                const next = { ...prev }
                delete next[key]
                return next
              })
              setStatus(`Removed sample field "${key}"`)
            }}
            onDeleteSelected={deleteSelected}
            onOpenBarcodePicker={openBarcodePickerEdit}
            onCropImage={(id) => startPhotoCrop('crop', id)}
          />
        )}
      </main>

      <footer className="statusbar">
        <span>{status}</span>
        <span>Ramko UI · local-first · no printer lock</span>
      </footer>

      <SaveTemplateDialog
        open={saveDialogOpen}
        mode={saveDialogMode}
        doc={doc}
        previewData={previewData}
        busy={busy}
        onClose={() => setSaveDialogOpen(false)}
        onConfirm={handleSaveJsonConfirm}
      />

      <BarcodePicker
        open={barcodePickerOpen}
        current={
          selected?.type === 'barcode' ? selected.symbology : undefined
        }
        onClose={() => setBarcodePickerOpen(false)}
        onSelect={handleBarcodePicked}
      />

      <ScanDialog
        open={scanOpen}
        initialImage={scanInitialImage}
        allowPlace
        onClose={() => {
          setScanOpen(false)
          setScanInitialImage(undefined)
          setScanPlacement(undefined)
        }}
        onPlaceAssets={placeDetectedAssets}
        onUse={(value, symbology, mode) => {
          if (mode === 'copy')
            setStatus(
              `Copied “${value.slice(0, 40)}” — paste into a field or add text and paste`,
            )
          else if (mode === 'fill' && selected?.type === 'barcode') {
            updateElement(selected.id, {
              value,
              ...(symbology ? { symbology } : {}),
            })
            setStatus(`Filled barcode with “${value.slice(0, 40)}”`)
          }
        }}
      />

      <ImportPicker
        open={importPick !== null}
        zipName={importPick?.zipName ?? ''}
        items={importPick?.items ?? []}
        busy={busy}
        onClose={() => setImportPick(null)}
        onPick={(path) => void handleImportPick(path)}
        onImportAllAsTemplates={() => void handleImportAllAsTemplates()}
      />

      {templateModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setTemplateModal(false)}
        >
          <div
            className="modal template-modal"
            role="dialog"
            aria-modal
            aria-labelledby="tpl-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="tpl-title">New label from template</h2>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => setTemplateModal(false)}
              >
                Close
              </button>
            </div>
            <div className="template-modal-body">
              <TemplateGallery
                variant="full"
                activeName={doc.name}
                activeTemplateId={activeSource?.templateId ?? null}
                activeThumbDoc={doc}
                onPick={applyTemplate}
                onCreateCustom={(d) =>
                  applyCustomDocument(
                    d,
                    `Custom ${d.size.w}×${d.size.h} mm — add barcodes, text, and boxes`,
                  )
                }
                onPickLibrary={(d, entry) => pickLibraryEntry(entry, d)}
                onNewLabelInFolder={createBlankLabelInFolder}
                onImportBartenderZip={(file, folder) =>
                  void handleImportBartenderZipAsTemplates(file, folder)
                }
                onReloadDefaultPack={handleReloadDefaultPack}
                onSyncFs01={handleSyncFs01}
                importBusy={busy}
                libraryEpoch={libraryEpoch}
              />
            </div>
          </div>
        </div>
      )}

      {canvasMenu && (
        <ContextMenu
          x={canvasMenu.clientX}
          y={canvasMenu.clientY}
          onClose={() => setCanvasMenu(null)}
        >
          <div className="cm-title">
            {canvasMenu.elementId
              ? menuIsPhoto
                ? 'Photo'
                : 'Object'
              : 'Canvas'}
          </div>
          {menuIsPhoto && (
            <>
              <button
                type="button"
                className="cm-item cm-item-strong"
                onClick={() => {
                  startPhotoCrop('crop', canvasMenu.elementId!)
                  setCanvasMenu(null)
                }}
              >
                Crop image
              </button>
              <button
                type="button"
                className="cm-item cm-item-strong"
                onClick={() => {
                  startPhotoCrop('cut', canvasMenu.elementId!)
                  setCanvasMenu(null)
                }}
              >
                Cut photo
              </button>
              <button
                type="button"
                className="cm-item cm-item-strong"
                onClick={() => {
                  startPhotoCrop('copy', canvasMenu.elementId!)
                  setCanvasMenu(null)
                }}
              >
                Copy photo
              </button>
              <div className="cm-note">
                Drag a box on the photo · Esc cancels
              </div>
            </>
          )}
          {!canvasMenu.elementId && (
            <>
              <button
                type="button"
                className="cm-item cm-item-strong"
                onClick={() => {
                  addPartFieldSet(
                    { x: canvasMenu.xMm, y: canvasMenu.yMm },
                    { x: canvasMenu.clientX, y: canvasMenu.clientY },
                  )
                  setCanvasMenu(null)
                }}
              >
                Add part set
              </button>
              <button
                type="button"
                className="cm-item cm-item-strong"
                onClick={() => {
                  addJulianDate({
                    x: canvasMenu.xMm,
                    y: canvasMenu.yMm,
                  })
                  setCanvasMenu(null)
                }}
              >
                Add Julian date (YYDDD)
              </button>
              <button
                type="button"
                className="cm-item cm-item-strong"
                onClick={() => {
                  addRunningSerial({
                    x: canvasMenu.xMm,
                    y: canvasMenu.yMm,
                  })
                  setCanvasMenu(null)
                }}
              >
                Add running #…
              </button>
              <div className="cm-note">More</div>
              <button
                type="button"
                className="cm-item cm-item-strong"
                onClick={() => {
                  setBarcodePickerMode('add')
                  setBarcodePickerOpen(true)
                  setCanvasMenu(null)
                }}
              >
                Add barcode…
              </button>
              <button
                type="button"
                className="cm-item cm-item-strong"
                onClick={() => {
                  setSymbolPick({
                    x: canvasMenu.clientX,
                    y: canvasMenu.clientY,
                    xMm: canvasMenu.xMm,
                    yMm: canvasMenu.yMm,
                  })
                  setCanvasMenu(null)
                }}
              >
                Add symbol…
              </button>
              {(
                [
                  ['text', 'Add text'],
                  ['rect', 'Add box'],
                  ['line', 'Add line'],
                  ['image', 'Add image'],
                  ['table', 'Add table'],
                  ['rfid', 'Add RFID'],
                  ['datetime', 'Add date/time'],
                ] as const
              ).map(([type, label]) => (
                <button
                  key={type}
                  type="button"
                  className="cm-item"
                  onClick={() => {
                    addElement(type, {
                      x: canvasMenu.xMm,
                      y: canvasMenu.yMm,
                    })
                    setCanvasMenu(null)
                  }}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className="cm-item"
                onClick={() => {
                  setScanInitialImage(undefined)
                  setScanPlacement({ x: canvasMenu.xMm, y: canvasMenu.yMm })
                  setScanOpen(true)
                  setCanvasMenu(null)
                }}
              >
                Scan / OCR…
              </button>
            </>
          )}
          <button
            type="button"
            className="cm-item"
            disabled={
              !imageSrcForConvert(canvasMenu.elementId) &&
              !imageSrcForConvert()
            }
            onClick={() => {
              openConvertImage({
                elementId: canvasMenu.elementId,
                at: { x: canvasMenu.xMm, y: canvasMenu.yMm },
              })
              if (canvasMenu.elementId) {
                setSelectedIds([canvasMenu.elementId])
              }
              setCanvasMenu(null)
            }}
          >
            Convert image (OCR)…
          </button>
          {canvasMenu.elementId && (
            <>
              {(() => {
                const clicked = doc.elements.find(
                  (e) => e.id === canvasMenu.elementId,
                )
                const canLoadPart =
                  clicked &&
                  (clicked.type === 'text' || clicked.type === 'barcode')
                const canName =
                  clicked &&
                  (clicked.type === 'text' ||
                    clicked.type === 'datetime' ||
                    clicked.type === 'barcode')
                const qrTarget =
                  doc.elements.find(
                    (e) =>
                      selectedIds.includes(e.id) &&
                      e.type === 'barcode' &&
                      (e.symbology === 'qrcode' ||
                        e.symbology === 'datamatrix' ||
                        e.symbology === 'gs1qrcode'),
                  ) ??
                  doc.elements.find(
                    (e) =>
                      e.type === 'barcode' &&
                      (e.symbology === 'qrcode' ||
                        e.symbology === 'datamatrix' ||
                        e.symbology === 'gs1qrcode'),
                  )
                if (!clicked || (!canName && !canLoadPart)) return null
                const ref =
                  clicked.refName ||
                  nextTextRefName({
                    ...doc,
                    elements: doc.elements.filter(
                      (e) => e.id !== clicked.id,
                    ),
                  })
                return (
                  <>
                    {canLoadPart && (
                      <button
                        type="button"
                        className="cm-item cm-item-strong"
                        onClick={() => {
                          setCanvasPartPick({
                            x: canvasMenu.clientX,
                            y: canvasMenu.clientY,
                          })
                          setCanvasMenu(null)
                        }}
                      >
                        Load sheet / Part #…
                      </button>
                    )}
                    {canName && (
                    <button
                      type="button"
                      className="cm-item"
                      onClick={() => {
                        const name =
                          window.prompt(
                            'Object name (for QR formula)',
                            clicked.refName || ref,
                          )?.trim() || ''
                        if (!name) {
                          setCanvasMenu(null)
                          return
                        }
                        updateElement(clicked.id, {
                          refName: normalizeRefName(name),
                        })
                        setStatus(`Named [${normalizeRefName(name)}]`)
                        setCanvasMenu(null)
                      }}
                    >
                      Object name…
                      {clicked.refName
                        ? ` ([${normalizeRefName(clicked.refName)}])`
                        : ''}
                    </button>
                    )}
                    {qrTarget && qrTarget.id !== clicked.id && (
                      <>
                        <button
                          type="button"
                          className="cm-item cm-item-strong"
                          onClick={() => {
                            const name = normalizeRefName(
                              clicked.refName || ref,
                            )
                            if (!clicked.refName) {
                              updateElement(clicked.id, { refName: name })
                            }
                            updateElement(qrTarget.id, {
                              value: `${qrTarget.value}[${name}]`,
                            })
                            setSelectedIds([qrTarget.id])
                            setStatus(`QR ← [${name}]`)
                            setCanvasMenu(null)
                          }}
                        >
                          Add [{normalizeRefName(clicked.refName || ref)}] to
                          QR
                        </button>
                      </>
                    )}
                  </>
                )
              })()}
              {doc.elements.find((e) => e.id === canvasMenu.elementId)
                ?.type === 'barcode' && (
                <button
                  type="button"
                  className="cm-item"
                  onClick={() => {
                    setSelectedIds([canvasMenu.elementId!])
                    setBarcodePickerMode('edit')
                    setBarcodePickerOpen(true)
                    setCanvasMenu(null)
                  }}
                >
                  Change barcode type…
                </button>
              )}
              {!menuIsPhoto && (
                <>
                  <button
                    type="button"
                    className="cm-item"
                    onClick={() => {
                      copySelected(canvasMenu.elementId)
                      setCanvasMenu(null)
                    }}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className="cm-item"
                    onClick={() => {
                      cutSelected(canvasMenu.elementId)
                      setCanvasMenu(null)
                    }}
                  >
                    Cut
                  </button>
                </>
              )}
              <button
                type="button"
                className="cm-item"
                onClick={() => {
                  duplicateSelected(canvasMenu.elementId)
                  setCanvasMenu(null)
                }}
              >
                Duplicate
              </button>
              <button
                type="button"
                className="cm-item danger"
                onClick={() => {
                  deleteSelected(canvasMenu.elementId)
                  setCanvasMenu(null)
                }}
              >
                Delete
              </button>
            </>
          )}
          <button
            type="button"
            className="cm-item"
            disabled={!canPaste}
            onClick={() => {
              paste({ x: canvasMenu.xMm, y: canvasMenu.yMm })
              setCanvasMenu(null)
            }}
          >
            Paste
          </button>
          {selectedIds.length >= 2 && (
            <>
              <div className="cm-note">Align selection</div>
              {(
                [
                  ['left', 'Align left'],
                  ['center-h', 'Align centers'],
                  ['right', 'Align right'],
                  ['top', 'Align top'],
                  ['middle', 'Align middle'],
                  ['bottom', 'Align bottom'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className="cm-item"
                  onClick={() => {
                    alignSelection(mode)
                    setCanvasMenu(null)
                  }}
                >
                  {label}
                </button>
              ))}
            </>
          )}
          <div className="cm-note">View</div>
          <button
            type="button"
            className="cm-item"
            onClick={() => {
              setSnapOn((v) => !v)
              setCanvasMenu(null)
            }}
          >
            Snap {snapOn ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            className="cm-item"
            onClick={() => {
              setGridOn((v) => !v)
              setCanvasMenu(null)
            }}
          >
            Grid {gridOn ? 'On' : 'Off'}
          </button>
          <div className="cm-note">Panels</div>
          <button
            type="button"
            className="cm-item"
            onClick={() => {
              setBuildFloat((v) => (v === 'layers' ? null : 'layers'))
              setCanvasMenu(null)
            }}
          >
            {buildFloat === 'layers' ? 'Hide layers' : 'Show layers'}
          </button>
          <button
            type="button"
            className="cm-item"
            onClick={() => {
              setBuildFloat((v) => (v === 'photos' ? null : 'photos'))
              setCanvasMenu(null)
            }}
          >
            {buildFloat === 'photos' ? 'Hide photos' : 'Show photos'}
          </button>
          <button
            type="button"
            className="cm-item"
            onClick={() => {
              setDocSettingsOpen(true)
              setCanvasMenu(null)
            }}
          >
            Label size &amp; settings…
          </button>
        </ContextMenu>
      )}
      {canvasPartPick && (
        <PartsQuickPickMenu
          x={canvasPartPick.x}
          y={canvasPartPick.y}
          activePart={doc.sampleData.sku || doc.sampleData.part || undefined}
          onClose={() => setCanvasPartPick(null)}
          onPick={(part) => {
            applyPartToLabel(part, ['part', 'description', 'customer'])
            setCanvasPartPick(null)
          }}
        />
      )}
      {symbolPick && (
        <SymbolPickerMenu
          x={symbolPick.x}
          y={symbolPick.y}
          onClose={() => setSymbolPick(null)}
          onPick={(id) => {
            void addSymbol(id, { x: symbolPick.xMm, y: symbolPick.yMm })
            setSymbolPick(null)
          }}
        />
      )}
    </div>
  )
}

/** Register image elements as reusable Template photos on the doc (dedup by src). */
function withPhotoAssets(
  d: LabelDocument,
  els: LabelElement[],
): LabelDocument {
  const images = els.filter(
    (e): e is Extract<LabelElement, { type: 'image' }> =>
      e.type === 'image' && Boolean(e.src),
  )
  if (!images.length) return d
  const existing = new Set((d.photos ?? []).map((p) => p.src))
  const added: TemplatePhoto[] = []
  for (const img of images) {
    if (existing.has(img.src)) continue
    existing.add(img.src)
    added.push({
      id: newId('photo'),
      src: img.src,
      name: img.name,
      w: img.w,
      h: img.h,
      addedAt: Date.now(),
    })
  }
  if (!added.length) return d
  return { ...d, photos: [...(d.photos ?? []), ...added] }
}

function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'ramko-label'
  )
}
