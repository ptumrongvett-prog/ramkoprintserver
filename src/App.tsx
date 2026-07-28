import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  BarcodeSymbology,
  DataRow,
  ElementType,
  LabelDocument,
  LabelElement,
  TemplatePhoto,
} from './types/label'
import { createDefaultDocument, createElementAt, duplicateElement } from './lib/defaults'
import { newId } from './lib/id'
import {
  loadWorkingDocument,
  loadWorkingMeta,
  saveWorkingDocument,
  saveWorkingMeta,
} from './lib/autoSave'
import { buildRowData } from './lib/serial'
import { downloadBlob, exportPdf, exportPng } from './lib/exportLabel'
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
import { squareBarcodeSize } from './lib/barcode'
import type { LabelTemplate } from './lib/templates'
import { LabelCanvas } from './components/LabelCanvas'
import { Inspector } from './components/Inspector'
import { BatchPrintPanel } from './components/BatchPrintPanel'
import { BarcodePicker } from './components/BarcodePicker'
import { ScanDialog } from './components/ScanDialog'
import { TemplateGallery } from './components/TemplateGallery'
import { CanvasToolbar } from './components/CanvasToolbar'
import { LayersPanel } from './components/LayersPanel'
import { ContextMenu } from './components/ContextMenu'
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
  ensureDefaultLabelPack,
  reloadDefaultLabelPack,
} from './lib/seedDefaultPack'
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
  claimLibraryPrintLock,
  heartbeatLibraryCheckout,
  heartbeatLibraryPrintLock,
  openLibraryTemplate,
  releaseLibraryCheckout,
  releaseLibraryPrintLock,
  requestLibraryPrintAccess,
  respondLibraryPrintRequest,
} from './lib/templateLibrary'
import {
  hasLiveHolder,
  isGrantLive,
  isRequestPending,
  printLockHolderLabel,
  printRequesterLabel,
  watchTemplatePrintLock,
  PRINT_LOCK_HEARTBEAT_MS,
  PRINT_REQUEST_TTL_MS,
  type TemplatePrintLock,
} from './lib/printLock'
import { alignElements, type AlignMode } from './lib/align'
import { isFullBleedBorder } from './lib/reflowLabel'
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
import { stationName } from './lib/relay'
import { EnterprisePanel } from './components/EnterprisePanel'
import { LoginGate } from './components/LoginGate'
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
    createHistory(restored.saved ?? createDefaultDocument()),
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
  const [leftTab, setLeftTab] = useState<LeftTab>(
    () => restored.meta.leftTab ?? 'design',
  )
  const [clipboard, setClipboard] = useState<LabelElement[]>([])
  /** Last canvas pointer (right-click / paste target) for ⌘V. */
  const pasteAtRef = useRef<{ x: number; y: number } | null>(null)
  /** Cut/Copy photo → drag a box on the image to crop that region. */
  const [photoCrop, setPhotoCrop] = useState<{
    mode: 'cut' | 'copy'
    elementId: string
  } | null>(null)
  const [canvasMenu, setCanvasMenu] = useState<{
    clientX: number
    clientY: number
    xMm: number
    yMm: number
    elementId: string | null
  } | null>(null)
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
  /** Re-evaluates request expiry while a prompt is on screen. */
  const [, setLockTick] = useState(0)

  useEffect(() => {
    void ensureSeedUsers()
  }, [])

  // Bundle shop pack into the library on first launch (no manual zip import).
  useEffect(() => {
    if (needsLogin) return
    let cancelled = false
    void (async () => {
      const author = getSession()?.name ?? session.name
      const result = await ensureDefaultLabelPack(author)
      if (cancelled) return
      // Always nudge the gallery — seed may finish before its listener is attached.
      setLibraryEpoch((n) => n + 1)
      if (result.status === 'seeded') {
        setStatus(
          `Loaded default label pack (${result.saved + result.updated} templates) — ${result.folderNames.join(', ')}`,
        )
      } else if (result.status === 'failed') {
        setStatus(result.error)
      }
    })()
    return () => {
      cancelled = true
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
    if (!printLock?.request) return
    const timer = window.setInterval(() => setLockTick((n) => n + 1), 15_000)
    return () => window.clearInterval(timer)
  }, [printLock?.request])

  // Keep our pending request alive so the holder's prompt does not expire.
  useEffect(() => {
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
      user: s.name,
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
    setDoc((d) => ({
      ...d,
      elements: d.elements.map((el) =>
        el.id === id ? ({ ...el, ...patch } as LabelElement) : el,
      ),
    }))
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
    void clearActiveSource().then(() => {
      setHistory(createHistory(next))
      setSelectedIds([])
      setPreviewData(buildRowData(next, undefined, 0, { controlled: false }))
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
  ) {
    void clearActiveSource().then(async () => {
      let lockedSource = source
      if (source?.templateId) {
        lockedSource = await claimLibraryPrintLock(
          source,
          effectiveSession().name,
        )
        if (!lockedSource.printLockOk) {
          setStatus(
            `Opened “${next.name}” — print locked by ${lockedSource.printLockedBy || 'another computer'}`,
          )
        }
      }
      setActiveSource(lockedSource)
      setHistory(createHistory(next))
      setSelectedIds([])
      setPreviewData(
        buildRowData(next, undefined, 0, {
          controlled: Boolean(lockedSource?.controlled),
        }),
      )
      setLeftTab(lockedSource?.mode === 'readonly' ? 'data' : 'design')
    })
  }

  function pickLibraryEntry(entry: { id: string; name: string }) {
    void openLibraryTemplate(entry.id, session.name).then((result) => {
      if (!result.ok && result.conflict) {
        loadLibraryDoc(result.doc, result.source)
        setStatus(
          `Checked out by ${result.checkedOutBy} — opened read-only. Print needs exclusive lock on this computer.`,
        )
        return
      }
      if (!result.ok) return
      loadLibraryDoc(result.doc, result.source)
      setStatus(
        result.source.controlled
          ? `Opened Controlled “${entry.name}” from server · exclusive edit + exclusive print`
          : `Opened “${entry.name}” · ${formatSizeInches(result.doc.size.w, result.doc.size.h)}`,
      )
    }).catch((err: unknown) => {
      setStatus(err instanceof Error ? err.message : 'Could not open template')
    })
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

  /** Enter simple crop mode: drag a rectangle on the photo to cut/copy it. */
  function startPhotoCrop(mode: 'cut' | 'copy', elementId: string) {
    const el = doc.elements.find((e) => e.id === elementId)
    if (!el || el.type !== 'image' || !el.src) {
      setStatus('Select a photo first')
      return
    }
    setSelectedIds([elementId])
    setPhotoCrop({ mode, elementId })
    setStatus(
      mode === 'cut'
        ? 'Drag a box on the photo to cut · Esc cancels'
        : 'Drag a box on the photo to copy · Esc cancels',
    )
  }

  /**
   * Take ONLY the drawn box out of the photo → clipboard + Template photos.
   * Cut punches the box out of the original; the original itself is kept.
   */
  async function applyPhotoCrop(info: {
    elementId: string
    mode: 'cut' | 'copy'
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
    el.w = Math.min(photo.w ?? el.w, doc.size.w)
    el.h = Math.min(photo.h ?? el.h, doc.size.h)
    el.x = Math.min(Math.max(0, el.x), Math.max(0, doc.size.w - el.w))
    el.y = Math.min(Math.max(0, el.y), Math.max(0, doc.size.h - el.h))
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
      const size = squareBarcodeSize(symbology, selected.w, selected.h)
      updateElement(selected.id, {
        symbology,
        humanReadable: option.humanReadable !== false,
        ...size,
      })
      setEditFocusKey((k) => k + 1)
      setStatus(`Symbology: ${option.label}`)
      return
    }
    const el = createElementAt('barcode', doc.size)
    if (el.type === 'barcode') {
      el.symbology = symbology
      el.humanReadable = option.humanReadable !== false
      const size = squareBarcodeSize(symbology, el.w, el.h)
      el.w = size.w
      el.h = size.h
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
      if (typing) return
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
      downloadBlob(blob, `${slug(doc.name)}.png`)
      setStatus('PNG exported')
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
      downloadBlob(blob, `${slug(doc.name)}.pdf`)
      setStatus('PDF exported (exact label size)')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'PDF export failed')
    } finally {
      setBusy(false)
    }
  }

  function handleSaveJson() {
    if (!can(session, 'design')) {
      setStatus('No design permission — sign in as designer/admin (Govern)')
      audit('permission_denied', 'save blocked')
      return
    }
    const blob = new Blob([JSON.stringify(doc, null, 2)], {
      type: 'application/json',
    })
    downloadBlob(blob, `${slug(doc.name)}.ramko.json`)
    audit('save_template', doc.name)
    setStatus('Template saved as JSON')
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
            {doc.size.w.toFixed(0)}×{doc.size.h.toFixed(0)} mm · {doc.dpi} DPI
          </span>
        </div>

        <div className="topbar-actions">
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
            onClick={handleSaveJson}
          >
            Save
          </button>
          <label
            className="btn btn-outline btn-sm file-btn"
            title="Ramko JSON, BarTender .btw / BTXML .xml, ZPL, or .zip of labels"
          >
            Import
            <input
              type="file"
              accept={IMPORT_ACCEPT}
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void handleImportFile(f)
                e.target.value = ''
              }}
            />
          </label>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={handleExportPng}
          >
            PNG
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={handleExportPdf}
          >
            PDF
          </button>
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
        }`}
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
              onClick={() => setLeftTab('design')}
            >
              Build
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
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'govern'}
              aria-pressed={leftTab === 'govern'}
              onClick={() => setLeftTab('govern')}
            >
              Govern
            </button>
          </div>

          {leftTab === 'design' ? (
            <div className="left-tab-body">
              <TemplateGallery
                activeName={doc.name}
                onPick={applyTemplate}
                onCreateCustom={(d) =>
                  applyCustomDocument(
                    d,
                    `Custom ${d.size.w}×${d.size.h} mm — add barcodes, text, and boxes`,
                  )
                }
                onPickLibrary={(_d, entry) => pickLibraryEntry(entry)}
                onImportBartenderZip={(file, folder) =>
                  void handleImportBartenderZipAsTemplates(file, folder)
                }
                onReloadDefaultPack={handleReloadDefaultPack}
                importBusy={busy}
                libraryEpoch={libraryEpoch}
              />
              <LayersPanel
                elements={doc.elements}
                selectedIds={selectedIds}
                onSelect={selectAndEdit}
                onAddBarcode={() => addElement('barcode')}
                onAdd={addElement}
              />
              <TemplatePhotos
                photos={doc.photos ?? []}
                onPlace={(p) => placePhoto(p)}
                onRemove={removePhoto}
              />
            </div>
          ) : leftTab === 'data' ? (
            <div className="left-tab-body">
              <BatchPrintPanel
                doc={doc}
                controlled={Boolean(activeSource?.controlled)}
                sourceTemplateId={activeSource?.templateId ?? null}
                printLockOk={
                  activeSource?.templateId
                    ? Boolean(activeSource.printLockOk)
                    : true
                }
                printLockedBy={activeSource?.printLockedBy ?? null}
                printSessionId={activeSource?.printSessionId ?? null}
                pendingPrintRequest={
                  activeSource?.printLockOk &&
                  isRequestPending(printLock) &&
                  printLock?.request &&
                  printLock.request.sessionId !== activeSource.printSessionId
                    ? printRequesterLabel(printLock.request)
                    : null
                }
                printRequestSent={printRequestSent}
                onRequestPrintAccess={() => void handleRequestPrintAccess()}
                onCancelPrintRequest={() => void handleCancelPrintRequest()}
                onRespondPrintRequest={(approve) =>
                  void handleRespondPrintRequest(approve)
                }
                onDocChange={updateDoc}
                onStatus={setStatus}
                onInsertField={insertField}
                externalRows={erpRows}
                onAudit={(action, detail, meta) => audit(action, detail, meta)}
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
                onStatus={setStatus}
                onLogout={handleLogout}
              />
            </div>
          )}
        </aside>

        <section className="canvas-column" aria-label="Label canvas">
          <CanvasToolbar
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
            onAddBarcode={() => addElement('barcode')}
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
          />
          <LabelCanvas
            doc={doc}
            previewData={previewData}
            selectedIds={selectedIds}
            snapMm={snapOn ? 1 : 0}
            showGrid={gridOn}
            showRulers={rulersOn}
            zoom={zoom}
            onEffectiveZoom={setEffectiveZoom}
            editable={activeSource?.mode !== 'readonly'}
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
        </section>

        <Inspector
          doc={doc}
          selected={selected}
          selection={selectedElements}
          editFocusKey={editFocusKey}
          onDocChange={updateDoc}
          onReplaceDoc={replaceDoc}
          onElementChange={updateElement}
          onElementsChange={updateElements}
          onSampleDataChange={(key, value) => {
            setDoc((d) => {
              const next = {
                ...d,
                sampleData: { ...d.sampleData, [key]: value },
              }
              setPreviewData((prev) => ({ ...prev, [key]: value }))
              return next
            })
          }}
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
        />
      </main>

      <footer className="statusbar">
        <span>{status}</span>
        <span>Ramko UI · local-first · no printer lock</span>
      </footer>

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
                onPick={applyTemplate}
                onCreateCustom={(d) =>
                  applyCustomDocument(
                    d,
                    `Custom ${d.size.w}×${d.size.h} mm — add barcodes, text, and boxes`,
                  )
                }
                onPickLibrary={(_d, entry) => pickLibraryEntry(entry)}
                onImportBartenderZip={(file, folder) =>
                  void handleImportBartenderZipAsTemplates(file, folder)
                }
                onReloadDefaultPack={handleReloadDefaultPack}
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
          {!canvasMenu.elementId && (
            <>
              {(
                [
                  ['barcode', 'Add barcode here'],
                  ['text', 'Add text here'],
                  ['rect', 'Add box here'],
                  ['line', 'Add line here'],
                  ['image', 'Add image here'],
                  ['datetime', 'Add date/time here'],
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
            </>
          )}
          {canvasMenu.elementId && (
            <>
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
        </ContextMenu>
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
