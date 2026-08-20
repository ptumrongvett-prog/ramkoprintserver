import { useEffect, useMemo, useRef, useState } from 'react'
import type { DataRow, LabelDocument } from '../types/label'
import { parseCsv } from '../lib/csv'
import { parseSpreadsheet } from '../lib/excel'
import {
  allocateJobSerials,
  buildRowData,
  DEFAULT_SERIAL_PAD,
  defaultSerialConfig,
  formatSerialValue,
  peekDocCentralNext,
  peekDocNextSerial,
  setJobNextSerial,
} from '../lib/serial'
import { currentJulianYyDdd } from '../lib/datetime'
import { MAX_PRINT_COPIES, parsePrintCopies } from '../lib/printQty'
import { batchToZpl } from '../lib/zpl'
import { batchToTspl } from '../lib/tspl'
import {
  saveBlob,
  saveText,
  exportBatchPdf,
  renderPrintPreviewCanvas,
} from '../lib/exportLabel'
import {
  isTauri,
  listOsPrinters,
  sendRawNamedPrinter,
  sendRawTcp,
  sendZplBrowserPrint,
} from '../lib/print'
import { dispatchPrint, sendViaNetwork } from '../lib/printDispatch'
import {
  builtInMasterUrl,
  checkRelayHealth,
  detectLocalRelay,
  fetchRelayTemplate,
  isMasterBound,
  isMasterLocked,
  isRelayPrintEnabled,
  listRelayPrinters,
  loadRelayConfig,
  LOCAL_RELAY_URL,
  localRelayUrl,
  masterProbeCandidates,
  masterStatusLabel,
  normalizeRelayPrinterDpi,
  resolveRelayUrlForPage,
  saveRelayConfig,
  stationName,
  type RelayConfig,
  type RelayPrinter,
} from '../lib/relay'
import { can, effectiveSession } from '../lib/accessControl'
import { type VerifiedOperator } from '../lib/operators'
import {
  lookupEmployee,
  prefetchEmployeeRoster,
} from '../lib/employeesRoster'
import {
  getColumnGapMm,
  getLabelsAcross,
  getOsPrinterName,
  getPrinterConnection,
  getPrinterLanguage,
  getPrintScalePct,
  getPrintRotateDeg,
  setPrintRotateDeg,
  type PrintRotateDeg,
  getSerialBaud,
  LANGUAGE_HINTS,
  resolvePrinterConnection,
  setColumnGapMm,
  setLabelsAcross,
  setOsPrinterName,
  setPrinterConnection,
  setPrinterLanguage,
  setPrintScalePct,
  setSerialBaud,
  type PrinterConnection,
  type PrinterLanguage,
} from '../lib/printerProfile'
import { AddDriverPanel } from './AddDriverPanel'
import {
  allPrinters,
  canSoftAutoSelectPrinter,
  emitterLanguage,
  findPrinter,
  getSelectedPrinterId,
  matchCatalogPrinterFromName,
  popularPrinters,
  preferOsPrinterName,
  preferRelayPrinter,
  resolveOsPrinterName,
  setSelectedPrinterId,
  type ThermalPrinterProfile,
} from '../lib/thermalPrinters'
import { registerFromPrintRows } from '../lib/trackTrace'
import { isWebSerialSupported, printRawViaSerial } from '../lib/printSerial'
import {
  appendPrintLog,
  clearPrintLog,
  loadPrintLog,
  type PrintLogEntry,
} from '../lib/printLog'
import { summarizePrintRows, type AuditMeta } from '../lib/audit'
import {
  finalizeWatchFile,
  getPrintApiStatus,
  onWatchDrop,
  onWatchError,
  proveZplPrint,
  rejectWatchFile,
  setPrintTemplate,
  startPrintApi,
  startWatchFolder,
  stopPrintApi,
  stopWatchFolder,
  validateZplCmd,
} from '../lib/automation'
import { Gs1Helper } from './Gs1Helper'
import { ScanDialog } from './ScanDialog'
import { PartsQuickPickMenu } from './PartsQuickPickMenu'
import {
  setTemplatePrintLockStatus,
  PrintLockConflictError,
  PRINT_LOCK_ENABLED,
} from '../lib/printLock'
import { recordCloudPrintEvent } from '../lib/cloudPrintEvents'
import { fetchShareLabelDocument } from '../lib/fs01TemplateSync'
import {
  initialFormValues,
  newFormField,
  printFormForDoc,
  savePrintForm,
  validateFormValues,
  type PrintFormField,
} from '../lib/printForms'
import { PartPickerPanel } from './PartPickerPanel'
import { lookupCachedPart } from '../lib/partsCatalog'
import {
  DEFAULT_PART_APPLY_COLUMNS,
  applyPartToDocument,
  extractPartNumberFromDoc,
  fetchMasterParts,
  lookupPartByNumber,
  partToSampleFields,
  type MasterPart,
  type PartApplyColumn,
} from '../lib/partsMaster'

/** Print-form keys that should offer right-click Part # picker. */
function isPartNumberFieldKey(key: string): boolean {
  const k = key
    .trim()
    .toLowerCase()
    .replace(/[#]+/g, '')
    .replace(/[\s.-]+/g, '_')
  return (
    k === 'pt_number' ||
    k === 'ptnumber' ||
    k === 'part' ||
    k === 'part_number' ||
    k === 'partnumber' ||
    k === 'partno' ||
    k === 'part_no' ||
    k === 'sku' ||
    k === 'product' ||
    k === 'product_code' ||
    k === 'item' ||
    k === 'item_number' ||
    k === 'itemno'
  )
}

type Props = {
  doc: LabelDocument
  /** Open label is a Controlled / sequential master template. */
  controlled?: boolean
  /** Library/relay id when opened from a shared or Controlled source. */
  sourceTemplateId?: string | null
  /** False when another computer holds the exclusive print lock. */
  printLockOk?: boolean
  /** Who holds the lock when printLockOk is false. */
  printLockedBy?: string | null
  /** Our Firestore print-lock session (required to mark printing / release). */
  printSessionId?: string | null
  /** Set while another station is waiting for us to hand the template over. */
  pendingPrintRequest?: string | null
  /** True once this station has asked the holder for access. */
  printRequestSent?: boolean
  onRequestPrintAccess?: () => void
  onCancelPrintRequest?: () => void
  onRespondPrintRequest?: (approve: boolean) => void
  onPreviewRow: (row: DataRow | null, index: number) => void
  onStatus: (msg: string) => void
  onDocChange: (patch: Partial<LabelDocument>) => void
  onInsertField: (field: string) => void
  onApplyBarcodeValue: (value: string) => void
  /** Part picker → chosen columns onto the canvas (App). */
  onPickPart?: (part: MasterPart, columns: PartApplyColumn[]) => void
  /** Rows pushed from ERP connector (Govern tab). */
  externalRows?: DataRow[] | null
  /** Who/what/when for Govern audit trail (+ research meta on the master) */
  onAudit?: (
    action: 'print' | 'reprint',
    detail: string,
    meta?: AuditMeta,
  ) => void
  /**
   * After a successful real print (network / driver / browser / PDF batch).
   * Receives the label with serial.start = last printed + step.
   */
  onAfterSuccessfulPrint?: (
    printedDoc: LabelDocument,
    info: { lastPrinted?: number; nextSerial?: number },
  ) => void | Promise<void>
}

export function BatchPrintPanel({
  doc,
  controlled = false,
  sourceTemplateId = null,
  printLockOk = true,
  printLockedBy = null,
  printSessionId = null,
  pendingPrintRequest = null,
  printRequestSent = false,
  onRequestPrintAccess,
  onCancelPrintRequest,
  onRespondPrintRequest,
  onPreviewRow,
  onStatus,
  onDocChange,
  onInsertField,
  onApplyBarcodeValue,
  onPickPart,
  externalRows = null,
  onAudit,
  onAfterSuccessfulPrint,
}: Props) {
  const [headers, setHeaders] = useState<string[]>([])
  const [csvRows, setCsvRows] = useState<DataRow[]>([])
  const [previewIndex, setPreviewIndex] = useState(0)
  const [host, setHost] = useState(
    () => localStorage.getItem('ramko-printer-host') || '10.6.0.22',
  )
  const [port, setPort] = useState(
    () => Number(localStorage.getItem('ramko-printer-port')) || 9100,
  )
  const [printerLang, setPrinterLangState] = useState<PrinterLanguage>(() =>
    getPrinterLanguage(),
  )
  const [labelsAcross, setLabelsAcrossState] = useState(() => getLabelsAcross())
  const [columnGapMm, setColumnGapMmState] = useState(() => getColumnGapMm())
  const [printScalePct, setPrintScalePctState] = useState(() =>
    getPrintScalePct(),
  )
  const [printRotateDeg, setPrintRotateDegState] = useState<PrintRotateDeg>(() =>
    getPrintRotateDeg(),
  )
  const [printPreview, setPrintPreview] = useState<{
    url: string
    widthMm: number
    heightMm: number
  } | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [printerConn, setPrinterConnState] = useState<PrinterConnection>(() =>
    resolvePrinterConnection(),
  )
  const [serialBaud, setSerialBaudState] = useState(() => getSerialBaud())
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<PrintLogEntry[]>(() => loadPrintLog())
  const [watchPath, setWatchPath] = useState(
    () => localStorage.getItem('ramko-watch-path') || '',
  )
  const [watching, setWatching] = useState(false)
  const [keepInPlace, setKeepInPlace] = useState(
    () => localStorage.getItem('ramko-watch-keep') === '1',
  )
  const keepInPlaceRef = useRef(keepInPlace)
  const [apiPort, setApiPort] = useState(17890)
  const [apiOn, setApiOn] = useState(false)
  const canDesign = can(effectiveSession(), 'design')
  const canPrint = can(effectiveSession(), 'print')
  const [formFields, setFormFields] = useState<PrintFormField[]>(() =>
    printFormForDoc(doc),
  )
  const [scanFieldKey, setScanFieldKey] = useState<string | null>(null)
  /** Right-click Part # picker for print-form fields (e.g. pt_number). */
  const [partPickMenu, setPartPickMenu] = useState<{
    x: number
    y: number
    fieldKey: string
  } | null>(null)
  const [operatorFields, setOperatorFields] = useState<Record<string, string>>(
    () => initialFormValues(printFormForDoc(doc)),
  )
  /** Designers see the prompt builder open so “Edit form fields” is not buried. */
  const [editForm, setEditForm] = useState(() =>
    can(effectiveSession(), 'design'),
  )

  /** Keep prompts in sync when opening another template. */
  useEffect(() => {
    const next = printFormForDoc(doc)
    setFormFields(next)
    const initial = initialFormValues(next)
    // Print count is `copies` only — never reuse on-label qty/quantity.
    if (!initial.copies) initial.copies = '1'
    if (!initial.copies_per_serial) initial.copies_per_serial = '1'
    setOperatorFields(initial)
    setEditForm(false)
    // Only when the open template identity / saved form changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.name, doc.size.w, doc.size.h, JSON.stringify(doc.printForm ?? null)])

  function commitFormFields(next: PrintFormField[]) {
    setFormFields(next)
    savePrintForm(next)
    onDocChange({ printForm: next })
  }
  const [printerId, setPrinterId] = useState(() => getSelectedPrinterId())
  const [osPrinters, setOsPrinters] = useState<string[]>([])
  const [osPrintersLoaded, setOsPrintersLoaded] = useState(false)
  const [osPrinterName, setOsPrinterNameState] = useState(() =>
    getOsPrinterName(),
  )
  /** Simple print UI mode (maps onto connection + action). */
  type EasyPrintMode = 'network' | 'driver' | 'browser' | 'pdf'
  const [easyMode, setEasyMode] = useState<EasyPrintMode>(() => {
    // Persist platform default on first visit (Tauri → OS driver, browser → Network).
    const c = resolvePrinterConnection()
    if (c === 'os-driver') return 'driver'
    if (c === 'browser-print') return 'browser'
    // Explicit "auto" still surfaces as Network in the easy picker.
    return 'network'
  })
  const [showDriverSetup, setShowDriverSetup] = useState(false)
  const [showAdvancedPrint, setShowAdvancedPrint] = useState(false)
  const [relayCfg, setRelayCfg] = useState<RelayConfig>(() => loadRelayConfig())
  const [relayState, setRelayState] = useState<{
    kind: 'idle' | 'checking' | 'ok' | 'down'
    detail: string
  }>({ kind: 'idle', detail: 'Not configured — this browser works on its own' })
  const [relayPrinters, setRelayPrinters] = useState<RelayPrinter[]>([])
  /** Ignore stale relay responses when boot + Refresh overlap. */
  const relayFetchGen = useRef(0)
  /** True when operator chose “Other — type IP…” instead of a shared printer. */
  const [forceCustomNetwork, setForceCustomNetwork] = useState(false)
  const [centralNext, setCentralNext] = useState<number | null>(null)
  /** Draft for "currently at" so multi-digit typing isn't clobbered. */
  const [currentlyAtDraft, setCurrentlyAtDraft] = useState<string | null>(null)
  const [confirmCentralReset, setConfirmCentralReset] = useState(false)
  /** Employee ID modal — resolve/reject when confirmed or cancelled. */
  const [codeGate, setCodeGate] = useState<{
    code: string
    error: string | null
    busy: boolean
  } | null>(null)
  const codeGateWaiter = useRef<{
    resolve: (op: VerifiedOperator) => void
    reject: (err: Error) => void
  } | null>(null)
  const printOperatorRef = useRef<VerifiedOperator | null>(null)

  useEffect(() => {
    prefetchEmployeeRoster()
  }, [])
  /** Label state after the latest allocate (serial advanced) — used for auto-save. */
  const jobDocRef = useRef<LabelDocument>(doc)
  const jobSerialRef = useRef<{ lastPrinted?: number; nextSerial?: number }>({})
  const opQty = operatorFields.copies ?? '1'
  const opCopiesPerSerial = operatorFields.copies_per_serial ?? '1'
  const selectedPrinter = findPrinter(printerId)

  /**
   * Require employee ID before every real print job (no cache — shop wants
   * ID entered each time). Looks up name from Ramko Emp Active sheet.
   */
  function requirePrintOperator(): Promise<VerifiedOperator> {
    if (codeGateWaiter.current) {
      return Promise.reject(new Error('Employee ID prompt already open'))
    }
    printOperatorRef.current = null
    return new Promise<VerifiedOperator>((resolve, reject) => {
      codeGateWaiter.current = { resolve, reject }
      setCodeGate({ code: '', error: null, busy: false })
    })
  }

  function cancelCodeGate() {
    const waiter = codeGateWaiter.current
    codeGateWaiter.current = null
    setCodeGate(null)
    waiter?.reject(new Error('Print cancelled — no employee ID'))
  }

  async function submitCodeGate() {
    if (!codeGate || codeGate.busy) return
    const code = codeGate.code.trim()
    if (!code) {
      setCodeGate((g) =>
        g
          ? {
              ...g,
              error: 'Employee ID required — printing is blocked without it',
            }
          : g,
      )
      return
    }
    setCodeGate((g) => (g ? { ...g, busy: true, error: null } : g))
    try {
      const emp = await lookupEmployee(code)
      if (!emp.employeeNumber?.trim() || !emp.displayName?.trim()) {
        throw new Error(
          `Unknown employee ID “${code}” — printing blocked`,
        )
      }
      const op: VerifiedOperator = {
        id: emp.employeeNumber,
        name: `${emp.displayName} (#${emp.employeeNumber})`,
      }
      printOperatorRef.current = op
      const waiter = codeGateWaiter.current
      codeGateWaiter.current = null
      setCodeGate(null)
      waiter?.resolve(op)
    } catch (err) {
      const raw =
        err instanceof Error ? err.message : 'Employee lookup failed'
      const msg = /unknown employee/i.test(raw)
        ? `Unknown employee ID “${code}” — printing blocked`
        : `${raw} — printing blocked`
      setCodeGate((g) =>
        g
          ? {
              ...g,
              busy: false,
              error: msg,
            }
          : g,
      )
    }
  }

  /** Multi-across stock: pack N label cells into each printer frame. */
  function acrossLayout() {
    return {
      labelsAcross,
      columnGapMm,
      fillAcross: true as const,
      printScale: printScalePct / 100,
      printRotate: printRotateDeg,
    }
  }

  /**
   * ZPL ^PW/^FO are in dots. Dots must match the printhead DPI or the label
   * shrinks to the top-left (203-dot math on a 300 DPI head ≈ ⅔ size).
   * Always returns a concrete DPI — never leave print on a guessed mismatch.
   */
  function resolvePrinterDpi(): 203 | 300 | 600 {
    const picked =
      relayPrinters.find((p) => p.id === relayCfg.printerId) ||
      relayPrinters.find(
        (p) =>
          p.host.trim() === host.trim() && Number(p.port) === Number(port),
      ) ||
      relayPrinters.find((p) => p.default) ||
      null
    const fromPrinter = normalizeRelayPrinterDpi(picked?.dpi)
    if (fromPrinter) return fromPrinter

    // Known plant printers when the shared list has not loaded yet.
    const h = host.trim()
    if (h === '10.6.0.22') return 300 // INJTrainer2
    if (h === '10.6.0.26' || h === '10.6.0.29' || h === '10.6.0.31') return 203

    return normalizeRelayPrinterDpi(doc.dpi) ?? 300
  }

  function withPrinterDpi(d: LabelDocument): LabelDocument {
    const dpi = resolvePrinterDpi()
    if (d.dpi === dpi) return d
    return { ...d, dpi }
  }

  /** Document used for the in-flight print job (DPI already matched to printer). */
  function jobDoc(): LabelDocument {
    return withPrinterDpi(jobDocRef.current ?? doc)
  }

  function closePrintPreview() {
    setPrintPreview((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url)
      return null
    })
  }

  async function openPrintPreview() {
    try {
      setPreviewBusy(true)
      const formErr = validateFormValues(formFields, operatorFields)
      if (formErr) {
        onStatus(formErr)
        return
      }
      const rows = previewPrintRows()
      const frameRows = rows.slice(0, Math.max(1, labelsAcross))
      const previewDoc = withPrinterDpi(doc)
      const canvas = await renderPrintPreviewCanvas(previewDoc, frameRows, {
        labelsAcross,
        columnGapMm,
        printScale: printScalePct / 100,
        dpi: previewDoc.dpi,
      })
      const { rotateCanvasCw } = await import('../lib/zpl')
      const shown =
        printRotateDeg === 0
          ? canvas
          : rotateCanvasCw(canvas, printRotateDeg)
      const url = await new Promise<string>((resolve, reject) => {
        shown.toBlob((blob) => {
          if (!blob) reject(new Error('Preview failed'))
          else resolve(URL.createObjectURL(blob))
        }, 'image/png')
      })
      const designWmm =
        labelsAcross * doc.size.w + Math.max(0, labelsAcross - 1) * columnGapMm
      const designHmm = doc.size.h
      const widthMm =
        printRotateDeg === 90 || printRotateDeg === 270
          ? designHmm
          : designWmm
      const heightMm =
        printRotateDeg === 90 || printRotateDeg === 270
          ? designWmm
          : designHmm
      setPrintPreview((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url)
        return { url, widthMm, heightMm }
      })
      onStatus(
        `Print preview · ${labelsAcross} col · ${printScalePct}% · ${
          printRotateDeg ? `${printRotateDeg}° · ` : ''
        }${doc.dpi} DPI`,
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Print preview failed')
    } finally {
      setPreviewBusy(false)
    }
  }

  /** Apply catalog language / DPI / port (and persist selection). */
  function applyCatalogPrinter(
    p: ThermalPrinterProfile,
    opts?: { announce?: boolean },
  ) {
    setPrinterId(p.id)
    setSelectedPrinterId(p.id)
    const lang = emitterLanguage(p.language)
    setPrinterLangState(lang)
    setPrinterLanguage(lang)
    setPort(p.port)
    onDocChange({ dpi: p.dpi })
    if (opts?.announce !== false) {
      onStatus(
        `${p.brand} ${p.model} → ${lang.toUpperCase()} @ ${p.dpi} DPI — ${p.notes}`,
      )
    }
  }

  /**
   * Match an OS / relay name onto the catalog (ZT510 preferred).
   * `soft` skips when the user already picked a non-default model.
   */
  function detectFromName(
    name: string,
    opts?: { soft?: boolean; announce?: boolean },
  ): boolean {
    const matched = matchCatalogPrinterFromName(name)
    if (!matched) return false
    if (opts?.soft !== false && !canSoftAutoSelectPrinter(matched.id)) {
      return false
    }
    if (matched.id === printerId) return false
    applyCatalogPrinter(matched, { announce: opts?.announce ?? false })
    return true
  }

  function setEasyPrintMode(mode: EasyPrintMode) {
    setEasyMode(mode)
    const conn: PrinterConnection =
      mode === 'driver'
        ? 'os-driver'
        : mode === 'browser'
          ? 'browser-print'
          : mode === 'network'
            ? 'network'
            : getPrinterConnection() === 'auto'
              ? 'auto'
              : 'network'
    if (mode !== 'pdf') {
      setPrinterConnState(conn)
      setPrinterConnection(conn)
    }
  }

  function updateRelay(patch: Partial<RelayConfig>) {
    if (
      isMasterLocked(relayCfg) &&
      !can(effectiveSession(), 'manageUsers') &&
      ('url' in patch || 'token' in patch || 'masterLocked' in patch)
    ) {
      // Always allow loopback → same-origin Vite proxy (not a host change).
      const onlyProxyRewrite =
        'url' in patch &&
        typeof patch.url === 'string' &&
        !('token' in patch) &&
        !('masterLocked' in patch) &&
        Boolean(relayCfg.url) &&
        resolveRelayUrlForPage(relayCfg.url) === patch.url &&
        patch.url !== relayCfg.url
      if (!onlyProxyRewrite) {
        onStatus('Master URL is locked — only admin can change it')
        return relayCfg
      }
    }
    const next = saveRelayConfig({ ...relayCfg, ...patch })
    setRelayCfg(next)
    if (!next.url) {
      setRelayState({
        kind: 'idle',
        detail: masterStatusLabel('unlinked', next),
      })
      setRelayPrinters([])
      setCentralNext(null)
    }
    return next
  }

  /** Link this browser to the local `npm run relay` process. */
  async function connectLocalRelay(announce = true) {
    const next = updateRelay({
      url: localRelayUrl(),
      printViaRelay: true,
      // Keep Print IP fields — do not force a seed relay printer id.
      printerId: '',
    })
    await testRelay(next, announce)
    return next
  }

  /** Ping the relay and refresh what it can offer this station. */
  async function testRelay(cfg: RelayConfig = relayCfg, announce = true) {
    // Rewrite loopback :17777 → same-origin /__ramko/relay when on Vite :1420
    // (Chrome Private Network Access blocks that).
    const resolvedUrl = resolveRelayUrlForPage(cfg.url || localRelayUrl())
    if (resolvedUrl && resolvedUrl !== cfg.url) {
      cfg = updateRelay({ url: resolvedUrl, printViaRelay: true })
    }
    if (!cfg.url) return
    const gen = ++relayFetchGen.current
    setRelayState({
      kind: 'checking',
      detail: masterStatusLabel('checking', cfg),
    })
    try {
      const health = await checkRelayHealth(cfg)
      if (gen !== relayFetchGen.current) return
      const detail = `${masterStatusLabel('linked', cfg)} · ${health.state.counters} counter(s), ${health.printers} printer(s)`
      setRelayState({ kind: 'ok', detail })
      const printers = await listRelayPrinters(cfg).catch(() => [] as RelayPrinter[])
      if (gen !== relayFetchGen.current) return
      if (printers.length) setRelayPrinters(printers)

      const preferred = preferRelayPrinter(printers)
      let nextCfg = cfg
      const userHost = host.trim()
      if (preferred && !cfg.printerId.trim() && !userHost) {
        nextCfg = updateRelay({ printerId: preferred.id })
      }
      const active =
        printers.find((p) => p.id === nextCfg.printerId) ??
        (userHost ? undefined : preferred)
      if (active) {
        if (!userHost || relayCfg.printerId === active.id) {
          applySharedPrinter(active, { announce: false })
        } else {
          setForceCustomNetwork(false)
          detectFromName(active.name, { soft: true, announce: false })
          if (active.port && (!port || port === 9100)) setPort(active.port)
          const dpi = normalizeRelayPrinterDpi(active.dpi)
          if (dpi) onDocChange({ dpi })
        }
      }

      if (doc.serial) {
        const { refreshCloudPeek } = await import('../lib/serial')
        await refreshCloudPeek(doc).catch(() => null)
        if (gen !== relayFetchGen.current) return
        setCentralNext(peekDocCentralNext(doc))
      }
      if (announce) onStatus(`Master ready — ${health.state.file}`)
    } catch (err) {
      if (gen !== relayFetchGen.current) return
      const why = err instanceof Error ? err.message : 'Master unreachable'
      setRelayState({
        kind: 'down',
        detail: `${masterStatusLabel('offline', cfg)} — ${why}`,
      })
      // Keep any printers already loaded — a racing retry must not wipe the list.
      if (announce) onStatus(why)
    }
  }

  /**
   * Floor Print setup Refresh — always re-resolve the relay URL (proxy first)
   * and reload the shared printer list.
   */
  async function refreshFloorPrinters(announce = true) {
    const gen = ++relayFetchGen.current
    let cfg = loadRelayConfig()
    const preferred = resolveRelayUrlForPage(cfg.url || localRelayUrl())
    if (preferred !== cfg.url) {
      cfg = updateRelay({ url: preferred, printViaRelay: true })
    } else if (!cfg.url) {
      cfg = updateRelay({ url: localRelayUrl(), printViaRelay: true })
    }

    const candidates = [
      cfg.url,
      ...masterProbeCandidates().filter((u) => u !== cfg.url),
    ].filter(Boolean)

    setRelayState({
      kind: 'checking',
      detail: masterStatusLabel('checking', cfg),
    })

    for (const url of candidates) {
      try {
        const next =
          url === cfg.url ? cfg : updateRelay({ url, printViaRelay: true })
        await checkRelayHealth(next)
        const printers = await listRelayPrinters(next)
        if (gen !== relayFetchGen.current) return
        if (!printers.length) continue
        setRelayPrinters(printers)
        setRelayState({
          kind: 'ok',
          detail: `${masterStatusLabel('linked', next)} · ${printers.length} printer(s)`,
        })
        const pick =
          printers.find((p) => p.id === next.printerId) ||
          preferRelayPrinter(printers)
        if (pick && !host.trim()) {
          applySharedPrinter(pick, { announce: false })
        }
        if (announce) {
          onStatus(
            `Printers ready — ${printers.map((p) => p.name).join(', ')}`,
          )
        }
        return
      } catch {
        /* try next candidate */
      }
    }

    if (gen !== relayFetchGen.current) return
    setRelayState({
      kind: 'down',
      detail: `${masterStatusLabel('offline', cfg)} — no printers`,
    })
    if (announce) {
      onStatus(
        'No printers from the print server — open http://127.0.0.1:1420 and confirm the relay is running',
      )
    }
  }

  function printLockBlocked(): string | null {
    if (!PRINT_LOCK_ENABLED) return null
    if (!sourceTemplateId) return null
    if (printLockOk && printSessionId) return null
    return (
      printLockedBy?.trim() ||
      'another computer — only one station may print this template at a time'
    )
  }

  function assertPrintAllowed() {
    const blocked = printLockBlocked()
    if (blocked) {
      throw new Error(
        `Nothing printed — template locked by ${blocked}`,
      )
    }
  }

  async function beginExclusivePrint() {
    if (!PRINT_LOCK_ENABLED) return
    assertPrintAllowed()
    if (!sourceTemplateId || !printSessionId) return
    try {
      await setTemplatePrintLockStatus({
        templateId: sourceTemplateId,
        sessionId: printSessionId,
        status: 'printing',
      })
    } catch (err) {
      if (err instanceof PrintLockConflictError) {
        throw new Error(
          `Nothing printed — ${err.message}`,
        )
      }
      throw err
    }
  }

  async function endExclusivePrint() {
    if (!PRINT_LOCK_ENABLED) return
    if (!sourceTemplateId || !printSessionId || !printLockOk) return
    try {
      await setTemplatePrintLockStatus({
        templateId: sourceTemplateId,
        sessionId: printSessionId,
        status: 'open',
      })
    } catch {
      /* lease may have expired — open/reclaim handles it */
    }
  }

  /**
   * Every print starts from the latest FS01 .ramko.json (auto-saved after print).
   * Returns a print-only snapshot — do not push layout onto the open canvas
   * (that was snapping elements after Print and felt like the label “moved”).
   */
  /**
   * FS01 supplies layout geometry; the open canvas supplies live field values
   * (Part# / PNAME / barcodes). Without this, print silently reverts to a
   * stale share file — e.g. Part 83470 (FRM L) printing as FRM R.
   */
  function mergeShareLayoutWithLiveData(
    share: LabelDocument,
    live: LabelDocument,
  ): LabelDocument {
    const liveById = new Map(live.elements.map((el) => [el.id, el]))
    const elements = share.elements.map((el) => {
      const liveEl = liveById.get(el.id)
      if (!liveEl || liveEl.type !== el.type) return el
      if (
        (el.type === 'text' ||
          el.type === 'barcode' ||
          el.type === 'qrcode' ||
          el.type === 'datetime') &&
        'value' in liveEl
      ) {
        return { ...el, value: liveEl.value } as typeof el
      }
      return el
    })
    return {
      ...share,
      elements,
      sampleData: {
        ...(share.sampleData || {}),
        ...(live.sampleData || {}),
      },
    }
  }

  async function syncPrintDocPartFromMaster(
    printDoc: LabelDocument,
  ): Promise<LabelDocument> {
    const partNum = extractPartNumberFromDoc(printDoc)
    if (!partNum) return printDoc
    let master = lookupCachedPart(partNum)
    if (!master) {
      try {
        const listed = await fetchMasterParts()
        master = lookupPartByNumber(listed.parts, partNum)
      } catch {
        return printDoc
      }
    }
    if (!master) return printDoc
    return applyPartToDocument(printDoc, master)
  }

  async function refreshPrintDocFromShare(
    base: LabelDocument,
  ): Promise<LabelDocument> {
    const fromShare = await fetchShareLabelDocument(base)
    if (!fromShare) return withPrinterDpi(base)
    const { stripAutoFit } = await import('../lib/textAutoFit')
    // Layout from share; Part# / PNAME / barcodes from what the operator sees.
    const merged = mergeShareLayoutWithLiveData(fromShare, base)
    return withPrinterDpi(stripAutoFit(merged))
  }

  function printReadiness(): { ok: boolean; detail: string } {
    const lockBlock = printLockBlocked()
    if (lockBlock) {
      return {
        ok: false,
        detail: `Blocked — template in use by ${lockBlock}. Only one computer at a time.`,
      }
    }
    // Serials live in the cloud (Firestore) — never browser localStorage.
    if (doc.serial) {
      return {
        ok: true,
        detail: 'Ready — serials from cloud master (never repeat, never local)',
      }
    }
    if (easyMode === 'pdf') {
      return { ok: true, detail: 'Ready — saves a PDF you can print anywhere' }
    }
    if (easyMode === 'browser') {
      return {
        ok: true,
        detail: 'Ready — needs Zebra Browser Print agent running',
      }
    }
    if (easyMode === 'driver') {
      if (!isTauri()) {
        return {
          ok: false,
          detail:
            'OS printer requires the desktop app — run npm run tauri:dev (or open the built .app). Browser / Cloudflare cannot use installed drivers.',
        }
      }
      if (!osPrinterName.trim()) {
        return {
          ok: false,
          detail: 'Pick an installed printer below (Refresh list)',
        }
      }
      if (
        osPrintersLoaded &&
        osPrinters.length > 0 &&
        !resolveOsPrinterName(osPrinterName, osPrinters)
      ) {
        return {
          ok: false,
          detail: `“${osPrinterName}” is not in the OS list — Refresh and pick ZT510 / ZDesigner queue`,
        }
      }
      if (osPrintersLoaded && osPrinters.length === 0) {
        return {
          ok: false,
          detail:
            'No OS printers found — add ZT510 in System Settings → Printers & Scanners (Mac) or Zebra Setup Utilities (Windows), then Refresh',
        }
      }
      const resolved =
        resolveOsPrinterName(osPrinterName, osPrinters) ?? osPrinterName.trim()
      return {
        ok: true,
        detail: `Ready → ${resolved}`,
      }
    }
    // network — desktop opens :9100; browser uses Vite print-bridge and/or relay
    if (!host.trim() && !relayCfg.printerId) {
      return { ok: false, detail: 'Enter printer IP address' }
    }
    const viaRelay = isRelayPrintEnabled(relayCfg)
    const target = relayCfg.printerId || `${host.trim()}:${port}`
    if (isTauri()) {
      return {
        ok: true,
        detail: `Ready → ${target} (${printerLang.toUpperCase()})`,
      }
    }
    if (viaRelay && relayState.kind === 'ok') {
      return {
        ok: true,
        detail: `Ready → ${target} (${printerLang.toUpperCase()}) via central server`,
      }
    }
    // Dev server already mounts /__ramko/print — do not block when relay health fails
    // (Chrome local-network permissions often break cross-port :17777 checks).
    return {
      ok: true,
      detail: `Ready → ${target} (${printerLang.toUpperCase()}) via print bridge${
        viaRelay && relayState.kind === 'down'
          ? ` · central server down at ${relayCfg.url}`
          : ''
      }`,
    }
  }

  async function printEasy() {
    if (!canPrint) {
      onStatus('Your role cannot print')
      return
    }
    const formErr = validateFormValues(formFields, operatorFields)
    if (formErr) {
      onStatus(formErr)
      return
    }
    const ready = printReadiness()
    if (!ready.ok) {
      onStatus(ready.detail)
      return
    }
    // Employee ID is required inside preparePrintJob (all print paths).
    if (easyMode === 'pdf') {
      await exportPdfBatch()
      return
    }
    if (easyMode === 'driver') {
      await printViaOsDriver()
      return
    }
    if (easyMode === 'browser') {
      await printBrowserPrint()
      return
    }
    await printTcp()
  }

  useEffect(() => {
    keepInPlaceRef.current = keepInPlace
    localStorage.setItem('ramko-watch-keep', keepInPlace ? '1' : '0')
  }, [keepInPlace])

  // Migrate saved "localhost" → 127.0.0.1 (IPv6 localhost often cannot reach the relay).
  useEffect(() => {
    if (!/\/\/localhost\b/i.test(relayCfg.url)) return
    const next = updateRelay({ url: relayCfg.url })
    if (next.url && next.url !== relayCfg.url) void testRelay(next, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relayCfg.url])

  // On mount: use a saved URL, or auto-detect localhost then VITE_MASTER_URL.
  // Keep probing every few seconds until a relay answers (covers "start relay after page load").
  useEffect(() => {
    let cancelled = false
    async function bootRelay() {
      // Re-normalize + persist (e.g. localhost → 127.0.0.1 for IPv4-only relay).
      let cfg = saveRelayConfig(loadRelayConfig())
      const pageUrl = resolveRelayUrlForPage(cfg.url || localRelayUrl())
      if (pageUrl && pageUrl !== cfg.url) {
        cfg = saveRelayConfig({ ...cfg, url: pageUrl, printViaRelay: true })
      }
      setRelayCfg(cfg)
      if (!cfg.url) {
        const probes = masterProbeCandidates()
        setRelayState({
          kind: 'checking',
          detail: masterStatusLabel('checking', {
            ...cfg,
            url: probes.join(' → '),
          }),
        })
        const found = await detectLocalRelay(cfg)
        if (cancelled) return
        if (found) {
          cfg = found
          setRelayCfg(found)
          const via =
            found.url === LOCAL_RELAY_URL ? 'local' : 'shared default'
          onStatus(`Master linked (${via}) at ${found.url}`)
        } else {
          setRelayState({
            kind: 'idle',
            detail: masterStatusLabel('unlinked', cfg),
          })
          return
        }
      }
      await refreshFloorPrinters(false)
    }
    void bootRelay()

    const retry = window.setInterval(() => {
      const cfg = loadRelayConfig()
      if (cfg.url || cancelled) return
      void detectLocalRelay(cfg).then((found) => {
        if (cancelled || !found) return
        setRelayCfg(found)
        onStatus(`Master linked at ${found.url}`)
        void testRelay(found, false)
      })
    }, 2000)

    // Desktop: list OS printers and soft-select ZT510 when present.
    if (isTauri()) void refreshOsPrinters()
    // Already-saved OS queue (or default host label) — match catalog once.
    const savedOs = getOsPrinterName().trim()
    if (savedOs) detectFromName(savedOs, { soft: true, announce: false })
    return () => {
      cancelled = true
      window.clearInterval(retry)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cloud counter previews are informational only. Refresh while serial is on;
  // never allocate from this cached value.
  useEffect(() => {
    if (!doc.serial) return
    const refresh = () => {
      void (async () => {
        const { refreshCloudPeek } = await import('../lib/serial')
        const n = await refreshCloudPeek(doc).catch(() => null)
        if (n != null) setCentralNext(n)
      })()
    }
    refresh()
    const timer = window.setInterval(refresh, 25_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.serial?.field, doc.name])

  const mergedRows = useMemo(() => {
    const base =
      csvRows.length === 0
        ? [buildRowData(doc, undefined, 0)]
        : csvRows.map((row, i) => buildRowData(doc, row, i))
    return base.map((row) => applyOperator(row, operatorFields))
  }, [csvRows, doc, operatorFields])

  const dataFields = useMemo(() => {
    const set = new Set<string>()
    Object.keys(doc.sampleData).forEach((k) => set.add(k))
    headers.forEach((h) => set.add(h))
    Object.keys(operatorFields).forEach((k) => set.add(k))
    if (doc.serial) set.add(doc.serial.field || 'serial')
    set.add('serial')
    set.add('julian')
    set.add('lot')
    set.add('qty')
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [doc.sampleData, doc.serial, headers, operatorFields])

  useEffect(() => {
    localStorage.setItem('ramko-printer-host', host)
    localStorage.setItem('ramko-printer-port', String(port))
  }, [host, port])

  // Keep registered template in sync for REST rows+template jobs
  useEffect(() => {
    if (!isTauri()) return
    void setPrintTemplate(JSON.stringify(doc))
  }, [doc])

  useEffect(() => {
    if (!isTauri()) return
    let unlistenDrop: (() => void) | undefined
    let unlistenErr: (() => void) | undefined

    onWatchDrop(async (payload) => {
      const leaveInPlace = keepInPlaceRef.current
      const afterOk = leaveInPlace ? 'kept in place' : '→ processed/'
      try {
        assertPrintAllowed()
        if (sourceTemplateId && printSessionId) {
          await beginExclusivePrint()
        }
        if (payload.kind === 'zpl' || payload.kind === 'tspl') {
          await sendRawTcp(host, port, payload.contents)
          if (!leaveInPlace) await finalizeWatchFile(payload.path)
          setLog(
            appendPrintLog({
              labelName: doc.name,
              method: 'watch',
              copies: 1,
              host,
              port,
              zpl: payload.contents,
              note: payload.path,
            }),
          )
          onStatus(`Watch: printed ${payload.kind.toUpperCase()} ${afterOk}`)
          return
        }
        if (payload.kind === 'csv') {
          const { headers: h, rows } = parseCsv(payload.contents)
          if (!rows.length) throw new Error('Watch CSV empty')
          setHeaders(h)
          setCsvRows(rows)
          const printDoc = await refreshPrintDocFromShare(doc)
          const base = rows.map((row) =>
            applyOperator({ ...printDoc.sampleData, ...row }, operatorFields),
          )
          let jobs = expandByQty(base, opQty)
          if (printDoc.serial) {
            const allocated = await allocateJobSerials(printDoc, jobs, {
              controlled: true,
            })
            if (allocated.source !== 'cloud' && allocated.source !== 'central') {
              throw new Error(
                'Watch print blocked — expected cloud serials, got a local number',
              )
            }
            jobs = allocated.rows
            onDocChange({
              serial: { ...printDoc.serial, start: allocated.nextAfter },
            })
          }
          jobs = expandByQty(jobs, opCopiesPerSerial)
          const zpl = await batchToZpl(printDoc, jobs, acrossLayout())
          await sendRawTcp(host, port, zpl)
          if (!leaveInPlace) await finalizeWatchFile(payload.path)
          setLog(
            appendPrintLog({
              labelName: printDoc.name,
              method: 'watch',
              copies: jobs.length,
              host,
              port,
              zpl,
              note: payload.path,
            }),
          )
          onStatus(`Watch: printed ${jobs.length} labels ${afterOk}`)
          return
        }
        if (payload.kind === 'json') {
          const parsed = JSON.parse(payload.contents) as
            | DataRow[]
            | { rows: DataRow[] }
          const rows = Array.isArray(parsed) ? parsed : parsed.rows
          if (!rows?.length) throw new Error('Watch JSON has no rows')
          const printDoc = await refreshPrintDocFromShare(doc)
          const base = rows.map((row) =>
            applyOperator({ ...printDoc.sampleData, ...row }, operatorFields),
          )
          let jobs = expandByQty(base, opQty)
          if (printDoc.serial) {
            const allocated = await allocateJobSerials(printDoc, jobs, {
              controlled: true,
            })
            if (allocated.source !== 'cloud' && allocated.source !== 'central') {
              throw new Error(
                'Watch print blocked — expected cloud serials, got a local number',
              )
            }
            jobs = allocated.rows
            onDocChange({
              serial: { ...printDoc.serial, start: allocated.nextAfter },
            })
          }
          jobs = expandByQty(jobs, opCopiesPerSerial)
          const zpl = await batchToZpl(printDoc, jobs, acrossLayout())
          await sendRawTcp(host, port, zpl)
          if (!leaveInPlace) await finalizeWatchFile(payload.path)
          setLog(
            appendPrintLog({
              labelName: doc.name,
              method: 'watch',
              copies: jobs.length,
              host,
              port,
              zpl,
              note: payload.path,
            }),
          )
          onStatus(`Watch: printed ${jobs.length} labels ${afterOk}`)
        }
      } catch (err) {
        try {
          if (!leaveInPlace) {
            await rejectWatchFile(payload.path)
            onStatus(
              `${err instanceof Error ? err.message : 'Watch print failed'} → failed/`,
            )
          } else {
            onStatus(
              err instanceof Error
                ? `${err.message} (file left in place)`
                : 'Watch print failed (file left in place)',
            )
          }
        } catch {
          onStatus(err instanceof Error ? err.message : 'Watch print failed')
        }
      } finally {
        await endExclusivePrint()
      }
    }).then((fn) => {
      unlistenDrop = fn
    })

    onWatchError((payload) => {
      onStatus(`Watch error: ${payload.error} (${payload.path})`)
    }).then((fn) => {
      unlistenErr = fn
    })

    return () => {
      unlistenDrop?.()
      unlistenErr?.()
    }
    // Lock helpers read the same props listed here; re-subscribing on identity
    // churn would drop watch-folder listeners mid-job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    doc,
    host,
    port,
    onStatus,
    operatorFields,
    opQty,
    opCopiesPerSerial,
    controlled,
    sourceTemplateId,
    printSessionId,
    printLockOk,
    printLockedBy,
  ])

  useEffect(() => {
    if (!isTauri()) return
    getPrintApiStatus().then((s) => {
      if (s) setApiOn(s.running)
    })
  }, [])

  async function refreshOsPrinters() {
    try {
      const list = await listOsPrinters()
      setOsPrinters(list)
      setOsPrintersLoaded(true)
      const preferred = preferOsPrinterName(list)
      let chosen = osPrinterName.trim()
      // Re-bind saved/typed names onto real CUPS/Windows queue names
      // (e.g. “ZT510” → “ZDesigner_ZT510”).
      const resolved = chosen
        ? resolveOsPrinterName(chosen, list)
        : undefined
      if (resolved && resolved !== chosen) {
        chosen = resolved
        setOsPrinterNameState(resolved)
        setOsPrinterName(resolved)
      } else if (!chosen && preferred) {
        chosen = preferred
        setOsPrinterNameState(preferred)
        setOsPrinterName(preferred)
      } else if (chosen && !resolved && preferred) {
        // Stale saved name — soft-select ZT510 when present.
        chosen = preferred
        setOsPrinterNameState(preferred)
        setOsPrinterName(preferred)
      }
      // Soft catalog match — ZT510 name → ZPL / 203 DPI / port 9100
      if (chosen && detectFromName(chosen, { soft: true, announce: false })) {
        onStatus(
          list.length
            ? `Found ${list.length} OS printer(s) — selected ${chosen}`
            : 'No OS printers found — add ZT510 in System Settings / Zebra Setup Utilities',
        )
        return
      }
      onStatus(
        list.length
          ? `Found ${list.length} OS printer(s)${chosen ? ` — ${chosen}` : ''}`
          : 'No OS printers found — add ZT510 in System Settings / Zebra Setup Utilities, then Refresh',
      )
    } catch (e) {
      setOsPrintersLoaded(true)
      onStatus(e instanceof Error ? e.message : 'Could not list OS printers')
    }
  }

  function applyRows(h: string[], rows: DataRow[], label: string) {
    setHeaders(h)
    setCsvRows(rows)
    setPreviewIndex(0)
    onPreviewRow(
      applyOperator(buildRowData(doc, rows[0], 0), operatorFields),
      0,
    )
    onStatus(`${label}: ${rows.length} rows`)
  }

  useEffect(() => {
    if (!externalRows?.length) return
    const h = Object.keys(externalRows[0] ?? {})
    applyRows(h, externalRows, 'ERP')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalRows])

  function loadDataFile(file: File) {
    const name = file.name.toLowerCase()
    if (name.endsWith('.csv')) {
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const { headers: h, rows } = parseCsv(String(reader.result))
          if (!rows.length) throw new Error('CSV has no data rows')
          applyRows(h, rows, 'CSV')
        } catch (err) {
          onStatus(err instanceof Error ? err.message : 'CSV load failed')
        }
      }
      reader.readAsText(file)
      return
    }
    if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const { headers: h, rows } = parseSpreadsheet(
            reader.result as ArrayBuffer,
            file.name,
          )
          if (!rows.length) throw new Error('Spreadsheet has no data rows')
          applyRows(h, rows, 'Excel')
        } catch (err) {
          onStatus(err instanceof Error ? err.message : 'Excel load failed')
        }
      }
      reader.readAsArrayBuffer(file)
      return
    }
    onStatus('Use .csv or .xlsx')
  }

  function setPreview(i: number) {
    const idx = Math.max(0, Math.min(mergedRows.length - 1, i))
    setPreviewIndex(idx)
    onPreviewRow(mergedRows[idx] ?? null, idx)
  }

  // Refresh preview when operator fields change
  useEffect(() => {
    onPreviewRow(mergedRows[previewIndex] ?? null, previewIndex)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [operatorFields])

  function logJob(
    method: PrintLogEntry['method'],
    zpl: string,
    copies: number,
    rows: DataRow[],
    note?: string,
    success = true,
  ) {
    const operatorName =
      printOperatorRef.current?.name || effectiveSession().name
    const employeeId = printOperatorRef.current?.id
    setLog(
      appendPrintLog({
        labelName: doc.name,
        method,
        copies,
        host,
        port,
        zpl,
        note,
      }),
    )
    const rowMeta = summarizePrintRows(rows)
    const target = `${host}:${port}`
    onAudit?.(
      'print',
      `${success ? '' : 'FAILED · '}${doc.name} · ${method} · ${copies} label(s) · ${target}${note ? ` · ${note}` : ''}${rowMeta.rowsSummary ? ` · ${rowMeta.rowsSummary}` : ''} · ${operatorName}`,
      {
        labelName: doc.name,
        method,
        copies,
        host,
        port,
        printer: target,
        success,
        operator: operatorName,
        ...(employeeId ? { employeeId } : {}),
        ...rowMeta,
      },
    )
    try {
      registerFromPrintRows(rows, { note: `print:${method}` })
    } catch {
      /* ledger optional */
    }
    const serials = rows
      .map((r) => {
        const v =
          r.serial ??
          r.Serial ??
          r.SERIAL ??
          r.barcode ??
          r.Barcode
        return v != null && String(v).trim() ? String(v) : ''
      })
      .filter(Boolean)
    void recordCloudPrintEvent({
      templateId: sourceTemplateId || 'ad-hoc',
      templateName: doc.name,
      station: relayCfg.station || stationName(),
      user: operatorName,
      employeeId: employeeId || undefined,
      copies,
      method,
      success,
      action: 'print',
      serials,
      printer: target,
      sku: rowMeta.sku,
      part: rowMeta.part,
      note,
    }).catch(() => {
      /* cloud ledger best-effort — local audit still recorded */
    })
    // Auto-save after real print jobs (not ZPL/TSPL downloads or failed jobs).
    if (
      success &&
      onAfterSuccessfulPrint &&
      (method === 'tcp' ||
        method === 'browser-print' ||
        method === 'pdf-batch' ||
        method === 'watch')
    ) {
      void Promise.resolve(
        onAfterSuccessfulPrint(jobDocRef.current, { ...jobSerialRef.current }),
      ).catch(() => {
        /* App reports status */
      })
    }
  }

  function auditPrintFailure(method: string, err: unknown, copies = 0) {
    const why = err instanceof Error ? err.message : String(err)
    const target = `${host}:${port}`
    const operatorName =
      printOperatorRef.current?.name || effectiveSession().name
    const employeeId = printOperatorRef.current?.id
    onAudit?.(
      'print',
      `FAILED · ${doc.name} · ${method} · ${target} · ${why}`,
      {
        labelName: doc.name,
        method,
        copies,
        host,
        port,
        printer: target,
        success: false,
        operator: operatorName,
        ...(employeeId ? { employeeId } : {}),
        rowsSummary: why.slice(0, 200),
      },
    )
    void recordCloudPrintEvent({
      templateId: sourceTemplateId || 'ad-hoc',
      templateName: doc.name,
      station: relayCfg.station || stationName(),
      user: operatorName,
      employeeId: employeeId || undefined,
      copies,
      method,
      success: false,
      action: method === 'reprint' ? 'reprint' : 'print',
      printer: target,
      note: why.slice(0, 240),
    }).catch(() => null)
  }

  /** Preview/count only — does not advance the durable counter. */
  function previewPrintRows(): DataRow[] {
    const unique = expandByQty(mergedRows, opQty)
    return expandByQty(unique, opCopiesPerSerial)
  }

  /**
   * Build job rows and permanently allocate serials from the cloud master.
   * Layout always refreshes from FS01 first (every successful print auto-saves).
   *
   * Order: expand unique labels → allocate one serial each → expand identical
   * copies per serial (same running number printed N times).
   */
  async function preparePrintJob(): Promise<DataRow[]> {
    // Hard gate: no employee ID / unknown ID → no print, no serial burn.
    try {
      await requirePrintOperator()
    } catch (err) {
      const why =
        err instanceof Error ? err.message : 'Print cancelled — no employee ID'
      throw new Error(why)
    }
    if (!printOperatorRef.current?.id?.trim()) {
      throw new Error('Employee ID required — printing blocked')
    }

    await beginExclusivePrint()
    // Shop source of truth for layout: the share file written after each print.
    let printDoc = await refreshPrintDocFromShare(doc)

    // Optional Controlled twin when FS01 file is missing (first print / new label).
    // Print-only — keep the open editor layout untouched.
    if (
      printDoc === doc &&
      controlled &&
      sourceTemplateId &&
      isMasterBound(relayCfg)
    ) {
      try {
        const live = await fetchRelayTemplate(sourceTemplateId, relayCfg)
        printDoc = mergeShareLayoutWithLiveData(live.doc, doc)
      } catch (err) {
        const why = err instanceof Error ? err.message : 'Master unreachable'
        throw new Error(
          `Nothing printed — Controlled template must be pulled from the server. ${why}`,
        )
      }
    }

    printDoc = withPrinterDpi(printDoc)
    // Force PNAME / DESC to match Parts Master for the Part# on the label
    // (prevents L/R mix-ups when the canvas or share file is stale).
    printDoc = await syncPrintDocPartFromMaster(printDoc)

    const base =
      csvRows.length === 0
        ? [applyOperator({ ...printDoc.sampleData }, operatorFields)]
        : csvRows.map((row) =>
            applyOperator({ ...printDoc.sampleData, ...row }, operatorFields),
          )
    const uniqueJobs = expandByQty(base, opQty)
    const perSerial = parsePrintCopies(opCopiesPerSerial)
    const totalPhysical = uniqueJobs.length * perSerial
    if (totalPhysical > MAX_PRINT_COPIES) {
      throw new Error(
        `Too many labels (${totalPhysical}). Max ${MAX_PRINT_COPIES.toLocaleString()} — lower Labels to print or Copies per serial.`,
      )
    }

    if (!printDoc.serial) {
      jobDocRef.current = printDoc
      jobSerialRef.current = {}
      return expandByQty(uniqueJobs, opCopiesPerSerial)
    }

    try {
      const { rows, nextAfter, source, values } = await allocateJobSerials(
        printDoc,
        uniqueJobs,
        { controlled: true },
      )
      if (source !== 'cloud' && source !== 'central') {
        throw new Error(
          'Nothing printed — expected cloud serials, got a local number',
        )
      }
      const nextSerial = { ...printDoc.serial, start: nextAfter }
      jobDocRef.current = { ...printDoc, serial: nextSerial }
      const lastPrinted =
        values.length > 0 ? values[values.length - 1]! : undefined
      jobSerialRef.current = { lastPrinted, nextSerial: nextAfter }
      onDocChange({ serial: nextSerial })
      if (source === 'cloud' || source === 'central') {
        setCentralNext(nextAfter)
        const { refreshCloudPeek } = await import('../lib/serial')
        await refreshCloudPeek(printDoc).catch(() => null)
        setCentralNext(peekDocCentralNext(printDoc) ?? nextAfter)
      }
      return expandByQty(rows, opCopiesPerSerial)
    } catch (err) {
      const why =
        err instanceof Error ? err.message : 'Cloud serial master unreachable'
      throw new Error(
        `Nothing printed — cloud serial numbers unavailable. ${why}`,
      )
    }
  }

  async function finishPrintBusy() {
    await endExclusivePrint()
    setBusy(false)
  }

  async function exportPdfBatch() {
    try {
      setBusy(true)
      const rows = await preparePrintJob()
      onStatus(`Exporting ${rows.length} PDF labels…`)
      const blob = await exportBatchPdf(jobDoc(), rows)
      const saved = await saveBlob(blob, `${slug(doc.name)}-batch.pdf`)
      logJob(
        'pdf-batch',
        await batchToZpl(jobDoc(), rows, acrossLayout()),
        rows.length,
        rows,
      )
      onStatus(
        saved.via === 'share'
          ? `PDF batch (${rows.length}) → ${saved.path}`
          : `PDF batch downloaded (${rows.length} labels)`,
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Batch PDF failed')
    } finally {
      await finishPrintBusy()
    }
  }

  async function downloadZpl() {
    try {
      setBusy(true)
      const rows = await preparePrintJob()
      const zpl = await batchToZpl(jobDoc(), rows, acrossLayout())
      const saved = await saveText(zpl, `${slug(doc.name)}.zpl`)
      logJob('zpl-download', zpl, rows.length, rows)
      onStatus(
        saved.via === 'share'
          ? `ZPL (${rows.length}) → ${saved.path}`
          : `ZPL downloaded (${rows.length} labels)`,
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'ZPL export failed')
    } finally {
      await finishPrintBusy()
    }
  }

  async function downloadTspl() {
    try {
      setBusy(true)
      const rows = await preparePrintJob()
      const tspl = batchToTspl(jobDoc(), rows, acrossLayout())
      const saved = await saveText(tspl, `${slug(doc.name)}.tspl`)
      logJob('zpl-download', tspl, rows.length, rows, 'TSPL')
      onStatus(
        saved.via === 'share'
          ? `TSPL (${rows.length}) → ${saved.path}`
          : `TSPL downloaded (${rows.length} labels) — Godex/TSC`,
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'TSPL export failed')
    } finally {
      await finishPrintBusy()
    }
  }

  async function printTcp() {
    try {
      setBusy(true)
      const rows = await preparePrintJob()
      const lang = printerLang
      const payload =
        lang === 'tspl'
          ? batchToTspl(jobDoc(), rows, acrossLayout())
          : await batchToZpl(jobDoc(), rows, acrossLayout())
      const sent = await sendViaNetwork(host.trim(), port, payload)
      logJob(
        'tcp',
        payload,
        rows.length,
        rows,
        `${lang.toUpperCase()} → ${sent.detail}`,
      )
      onStatus(
        `Sent ${rows.length} label(s) via ${sent.method === 'relay' ? 'central server' : 'TCP'} → ${sent.detail}`,
      )
    } catch (err) {
      auditPrintFailure('tcp', err)
      onStatus(err instanceof Error ? err.message : 'TCP print failed')
    } finally {
      await finishPrintBusy()
    }
  }

  async function printUsbSerial() {
    try {
      setBusy(true)
      const rows = await preparePrintJob()
      const lang = printerLang
      const payload =
        lang === 'tspl'
          ? batchToTspl(jobDoc(), rows, acrossLayout())
          : await batchToZpl(jobDoc(), rows, acrossLayout())
      const detail = await printRawViaSerial(payload, serialBaud)
      logJob('tcp', payload, rows.length, rows, detail)
      onStatus(`Sent ${rows.length} label(s) — ${detail}`)
    } catch (err) {
      auditPrintFailure('usb-serial', err)
      onStatus(err instanceof Error ? err.message : 'USB serial print failed')
    } finally {
      await finishPrintBusy()
    }
  }

  async function printViaOsDriver() {
    try {
      setBusy(true)
      if (!isTauri()) {
        onStatus(
          'OS printer requires the desktop app — run npm run tauri:dev (or open the built .app)',
        )
        return
      }
      const target =
        resolveOsPrinterName(osPrinterName, osPrinters) ??
        osPrinterName.trim()
      if (!target) {
        onStatus('Select an OS / Zebra printer first (Refresh list)')
        return
      }
      if (target !== osPrinterName.trim()) {
        setOsPrinterNameState(target)
        setOsPrinterName(target)
      }
      const rows = await preparePrintJob()
      const payload =
        printerLang === 'tspl'
          ? batchToTspl(jobDoc(), rows, acrossLayout())
          : await batchToZpl(jobDoc(), rows, acrossLayout())
      await sendRawNamedPrinter(target, payload)
      logJob('tcp', payload, rows.length, rows, `os-driver:${target}`)
      onStatus(`Sent ${rows.length} label(s) via OS driver → ${target}`)
    } catch (err) {
      auditPrintFailure('os-driver', err)
      onStatus(err instanceof Error ? err.message : 'OS driver print failed')
    } finally {
      await finishPrintBusy()
    }
  }

  async function printSmart() {
    try {
      setBusy(true)
      const rows = await preparePrintJob()
      const result = await dispatchPrint({
        doc: jobDoc(),
        rows,
        host: host.trim(),
        port,
        lang: printerLang,
        connection: printerConn,
        osPrinterName,
      })
      logJob(
        result.method === 'browser-print' ? 'browser-print' : 'tcp',
        result.payload,
        rows.length,
        rows,
        result.detail,
      )
      onStatus(
        `Printed ${rows.length} label(s) via ${result.method} (${result.detail})`,
      )
    } catch (err) {
      auditPrintFailure(printerConn || 'print', err)
      onStatus(err instanceof Error ? err.message : 'Print failed')
    } finally {
      await finishPrintBusy()
    }
  }

  async function proveZpl(send: boolean) {
    try {
      setBusy(true)
      if (!isTauri()) {
        const rows = previewPrintRows()
        const zpl = await batchToZpl(withPrinterDpi(doc), rows, acrossLayout())
        await validateZplCmd(zpl)
        onStatus(
          `ZPL structure OK (^XA/^XZ, ${rows.length} label(s)). Run tauri:dev to TCP prove.`,
        )
        return
      }
      const result = await proveZplPrint({
        host: host.trim(),
        port,
        send,
      })
      if (result.printed) {
        logJob('tcp', result.zpl_preview, 1, [], 'prove-out')
      }
      onStatus(result.message)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Prove ZPL failed')
    } finally {
      setBusy(false)
    }
  }

  async function printBrowserPrint() {
    try {
      setBusy(true)
      const rows = await preparePrintJob()
      const zpl = await batchToZpl(jobDoc(), rows, acrossLayout())
      const name = await sendZplBrowserPrint(zpl)
      logJob('browser-print', zpl, rows.length, rows, name)
      onStatus(`Sent ${rows.length} labels via Browser Print → ${name}`)
    } catch (err) {
      auditPrintFailure('browser-print', err)
      onStatus(err instanceof Error ? err.message : 'Browser Print failed')
    } finally {
      await finishPrintBusy()
    }
  }

  async function reprint(entry: PrintLogEntry) {
    try {
      await requirePrintOperator()
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Reprint cancelled')
      return
    }
    const operatorName =
      printOperatorRef.current?.name || effectiveSession().name
    try {
      setBusy(true)
      assertPrintAllowed()
      if (sourceTemplateId && printSessionId) {
        await beginExclusivePrint()
      }
      if (isTauri()) {
        await sendRawTcp(entry.host || host, entry.port || port, entry.zpl)
        setLog(
          appendPrintLog({
            labelName: entry.labelName,
            method: 'tcp',
            copies: entry.copies,
            host: entry.host || host,
            port: entry.port || port,
            zpl: entry.zpl,
            note: `reprint of ${entry.id}`,
          }),
        )
        const target = `${entry.host || host}:${entry.port || port}`
        onAudit?.(
          'reprint',
          `${entry.labelName} · reprint of ${entry.id} · ${entry.copies} label(s) · ${target} · ${operatorName}`,
          {
            labelName: entry.labelName,
            method: 'tcp',
            copies: entry.copies,
            host: entry.host || host,
            port: entry.port || port,
            printer: target,
            success: true,
            operator: operatorName,
            ...(printOperatorRef.current?.id
              ? { employeeId: printOperatorRef.current.id }
              : {}),
            rowsSummary: `reprint of ${entry.id}`,
          },
        )
        void recordCloudPrintEvent({
          templateId: sourceTemplateId || 'ad-hoc',
          templateName: entry.labelName,
          station: relayCfg.station || stationName(),
          user: operatorName,
          employeeId: printOperatorRef.current?.id,
          copies: entry.copies,
          method: 'tcp',
          success: true,
          action: 'reprint',
          printer: target,
          note: `reprint of ${entry.id}`,
        }).catch(() => null)
        onStatus(`Reprinted ${entry.copies} label(s)`)
      } else {
        const saved = await saveText(entry.zpl, `reprint-${entry.id}.zpl`)
        onStatus(
          saved.via === 'share'
            ? `Desktop required for TCP reprint — ZPL saved → ${saved.path}`
            : 'Desktop required for TCP reprint — downloaded ZPL instead',
        )
      }
    } catch (err) {
      auditPrintFailure('reprint', err, entry.copies)
      onStatus(err instanceof Error ? err.message : 'Reprint failed')
    } finally {
      await finishPrintBusy()
    }
  }

  async function toggleWatch() {
    try {
      if (watching) {
        await stopWatchFolder()
        setWatching(false)
        onStatus('Watch folder stopped')
        return
      }
      if (!watchPath.trim()) throw new Error('Enter a folder path to watch')
      localStorage.setItem('ramko-watch-path', watchPath.trim())
      await startWatchFolder(watchPath.trim())
      setWatching(true)
      onStatus(
        keepInPlace
          ? `Watching ${watchPath.trim()} — keep-in-place (files not moved)`
          : `Watching ${watchPath.trim()} — drops move to processed/ after print`,
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Watch failed')
    }
  }

  async function toggleApi() {
    try {
      if (apiOn) {
        await stopPrintApi()
        setApiOn(false)
        onStatus('Print API stopped')
        return
      }
      await setPrintTemplate(JSON.stringify(doc))
      await startPrintApi({
        listenPort: apiPort,
        printerHost: host.trim(),
        printerPort: port,
      })
      setApiOn(true)
      onStatus(`Print API on http://127.0.0.1:${apiPort}/v1/print`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'API start failed')
    }
  }

  const serial = doc.serial
  const jobCount = previewPrintRows().length
  /** All serials are cloud-only — no browser localStorage counters. */
  const centralSerials = Boolean(serial)
  const canManageCentralSerials = can(effectiveSession(), 'manageUsers')
  const nextSerial = centralSerials
    ? (centralNext ?? peekDocNextSerial(doc))
    : null
  const nextSerialFormatted =
    serial && nextSerial !== null
      ? formatSerialValue(serial, nextSerial)
      : null
  const ready = printReadiness()

  const activeNetworkPrinter = forceCustomNetwork
    ? undefined
    : (relayPrinters.find((p) => p.id === relayCfg.printerId) ??
      relayPrinters.find(
        (p) => p.host.trim() === host.trim() && Number(p.port) === Number(port),
      ))
  const networkPrinterSelectValue = activeNetworkPrinter?.id ?? '__custom__'
  const showCustomNetworkIp =
    easyMode === 'network' &&
    (forceCustomNetwork ||
      !relayPrinters.length ||
      networkPrinterSelectValue === '__custom__')

  function applySharedPrinter(picked: RelayPrinter, opts?: { announce?: boolean }) {
    setForceCustomNetwork(false)
    updateRelay({ printerId: picked.id })
    // Catalog match is optional (station names like INJTrainer2 ≠ “ZT510”).
    detectFromName(picked.name, { soft: false, announce: false })
    setHost(picked.host)
    setPort(picked.port)
    const dpi = normalizeRelayPrinterDpi(picked.dpi)
    if (dpi) {
      onDocChange({ dpi })
      // Keep advanced catalog in sync so ZPL emitter uses the right head.
      const catalogId = dpi === 300 ? 'zebra-zt510-300' : 'zebra-zt510'
      const catalog = findPrinter(catalogId)
      if (catalog) applyCatalogPrinter(catalog, { announce: false })
    }
    if (opts?.announce !== false) {
      onStatus(
        `Printer → ${picked.name} · ${dpi ?? doc.dpi} DPI · ${picked.host}:${picked.port}`,
      )
    }
  }

  function handlePickPart(part: MasterPart, columns: PartApplyColumn[]) {
    // Canvas first — avoid applyRows/onPreviewRow racing with a stale doc.
    onPickPart?.(part, columns)
    const fields = partToSampleFields(part, columns)
    setHeaders(Object.keys(fields))
    setCsvRows([fields])
    setPreviewIndex(0)
    onStatus(`Part ${part.part} → canvas`)
  }

  /** Fill print-form fields from a master part (and update canvas preview). */
  function applyPartToPrintForm(part: MasterPart, targetKey: string) {
    const mapped = partToSampleFields(part, DEFAULT_PART_APPLY_COLUMNS)
    const scanPart = mapped.pt_number || mapped.sku || part.part
    setOperatorFields((prev) => {
      const next = { ...prev, ...mapped, [targetKey]: scanPart }
      for (const f of formFields) {
        const k = f.key
        const lower = k.toLowerCase()
        if (isPartNumberFieldKey(k)) next[k] = scanPart
        if (
          (lower === 'description' ||
            lower === 'desc' ||
            lower === 'product_name' ||
            lower === 'desc_number') &&
          mapped.description
        ) {
          next[k] = mapped.description
        }
        if (
          (lower === 'customer' || lower === 'cust') &&
          mapped.customer
        ) {
          next[k] = mapped.customer
        }
      }
      return next
    })
    onPickPart?.(part, DEFAULT_PART_APPLY_COLUMNS)
    onStatus(
      scanPart !== part.part.trim()
        ? `Part ${scanPart} (barcode; list had “${part.part}”)`
        : `Part ${part.part}`,
    )
  }

  /** Floor operators always; designers default to the same easy panel. */
  const [fullPrintPanel, setFullPrintPanel] = useState(false)
  const simplePrint = !canDesign || !fullPrintPanel

  useEffect(() => {
    if (simplePrint) setEasyMode('network')
  }, [simplePrint])

  // Floor print UI: always refresh the shared printer list when this panel is shown.
  useEffect(() => {
    if (!simplePrint) return
    void refreshFloorPrinters(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when panel opens / master URL changes
  }, [simplePrint, relayCfg.url])

  // If the saved IP matches a shared printer, prefer the named list (not a raw IP box).
  useEffect(() => {
    if (!simplePrint || !relayPrinters.length || forceCustomNetwork) return
    if (relayCfg.printerId) return
    const match = relayPrinters.find(
      (p) => p.host.trim() === host.trim() && Number(p.port) === Number(port),
    )
    if (match) applySharedPrinter(match, { announce: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simplePrint, relayPrinters, host, port, forceCustomNetwork, relayCfg.printerId])

  const promptFields = formFields.filter((f) => {
    const k = f.key.toLowerCase()
    // Print count controls have their own UI — never bind to on-label fields.
    return (
      k !== 'copies' &&
      k !== 'labels' &&
      k !== 'labels_to_print' &&
      k !== 'copies_per_serial'
    )
  })

  function partsInBoxLabel(f: PrintFormField): string {
    const k = f.key.toLowerCase()
    if (
      k === 'quantity' ||
      k === 'qty' ||
      k === 'qty_on_label' ||
      k === 'label_qty'
    ) {
      return 'Parts in box'
    }
    return f.label
  }

  function renderFormField(f: PrintFormField) {
    const value = operatorFields[f.key] ?? ''
    const title = partsInBoxLabel(f)
    const isPartsInBox = title === 'Parts in box'

    function setFieldValue(raw: string) {
      setOperatorFields((prev) => {
        const next = { ...prev, [f.key]: raw }
        if (isPartsInBox) {
          next.quantity = raw
          next.QUANTITY = raw
          next.qty = raw
        }
        return next
      })
    }

    if (f.type === 'checkbox') {
      return (
        <label className="check" key={f.id}>
          <input
            type="checkbox"
            checked={value === 'true'}
            onChange={(e) =>
              setFieldValue(e.target.checked ? 'true' : 'false')
            }
          />
          {title}
          {f.required ? ' *' : ''}
        </label>
      )
    }
    if (f.type === 'select') {
      const opts = (f.options ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      return (
        <label className="field-stack" key={f.id}>
          {title}
          {f.required ? ' *' : ''}
          <select
            className="input input-lg"
            value={value}
            onChange={(e) => setFieldValue(e.target.value)}
          >
            <option value="">—</option>
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
      )
    }
    if (f.type === 'textarea') {
      return (
        <label className="field-stack" key={f.id}>
          {title}
          {f.required ? ' *' : ''}
          <textarea
            className="input"
            rows={3}
            value={value}
            placeholder={f.placeholder}
            onChange={(e) => setFieldValue(e.target.value)}
          />
        </label>
      )
    }
    return (
      <label className="field-stack" key={f.id}>
        {title}
        {f.required ? ' *' : ''}
        {isPartNumberFieldKey(f.key) && (
          <span className="hint">Right-click → pick Part # from database</span>
        )}
        {isPartsInBox && (
          <span className="hint">
            Pieces in this box — shows as QUANTITY on the label
          </span>
        )}
        <div className="field-with-scan">
          <input
            className="input input-lg"
            type={
              f.type === 'number' || isPartsInBox
                ? 'number'
                : f.type === 'date'
                  ? 'date'
                  : 'text'
            }
            value={value}
            placeholder={
              isPartNumberFieldKey(f.key)
                ? 'Right-click to pick Part #'
                : isPartsInBox
                  ? 'e.g. 50'
                  : f.placeholder
            }
            onChange={(e) => setFieldValue(e.target.value)}
            onContextMenu={
              isPartNumberFieldKey(f.key)
                ? (e) => {
                    e.preventDefault()
                    setPartPickMenu({
                      x: e.clientX,
                      y: e.clientY,
                      fieldKey: f.key,
                    })
                  }
                : undefined
            }
          />
          {isPartNumberFieldKey(f.key) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title="Pick Part # from database"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setPartPickMenu({
                  x: r.left,
                  y: r.bottom + 4,
                  fieldKey: f.key,
                })
              }}
            >
              Part…
            </button>
          )}
        </div>
      </label>
    )
  }

  const lockAlerts = (
    <>
      {PRINT_LOCK_ENABLED && sourceTemplateId ? (
        <div
          className={`alert ${printLockOk ? 'alert-success' : 'alert-danger'}`}
          role="status"
        >
          {printLockOk ? (
            <p className="body">
              <strong>Exclusive print lock:</strong> this computer holds “
              {doc.name}”. Other stations cannot print this template until you
              close it, switch labels, or hand it over.
            </p>
          ) : (
            <>
              <p className="body">
                <strong>Print blocked:</strong> in use by{' '}
                {printLockedBy || 'another computer'}. Only one computer may
                print this template at a time.
              </p>
              <div className="print-inline-actions">
                {printRequestSent ? (
                  <>
                    <span className="hint">
                      Waiting for {printLockedBy || 'them'} to allow or decline…
                    </span>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => onCancelPrintRequest?.()}
                    >
                      Cancel request
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onRequestPrintAccess?.()}
                  >
                    Request access
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      ) : null}

      {PRINT_LOCK_ENABLED && pendingPrintRequest ? (
        <div className="alert alert-info" role="status">
          <p className="body">
            <strong>{pendingPrintRequest}</strong> would like to print “
            {doc.name}”. Allowing hands the template over — you will not be able
            to print it again until you ask for it back.
          </p>
          <div className="print-inline-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => onRespondPrintRequest?.(true)}
            >
              {busy ? 'Finishing print…' : 'Allow and hand over'}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => onRespondPrintRequest?.(false)}
            >
              Not right now
            </button>
          </div>
        </div>
      ) : null}
    </>
  )

  const codeGateModal = codeGate ? (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !codeGate.busy) cancelCodeGate()
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-code-title"
      >
        <header className="modal-header">
          <h2 id="print-code-title">Employee ID</h2>
          <button
            type="button"
            className="btn btn-subtle"
            disabled={codeGate.busy}
            onClick={cancelCodeGate}
          >
            Cancel
          </button>
        </header>
        <p className="section-lead">
          Enter a valid employee ID from the Ramko employee list. Printing is
          blocked if the ID is missing or not found — your name is recorded on
          the shared print log.
        </p>
        <label className="field-stack">
          Employee ID
          <input
            className="input"
            type="text"
            inputMode="numeric"
            autoFocus
            autoComplete="off"
            placeholder="e.g. 361"
            value={codeGate.code}
            disabled={codeGate.busy}
            onChange={(e) =>
              setCodeGate((g) =>
                g ? { ...g, code: e.target.value, error: null } : g,
              )
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submitCodeGate()
              }
              if (e.key === 'Escape' && !codeGate.busy) cancelCodeGate()
            }}
          />
        </label>
        {codeGate.error ? (
          <p className="govern-note is-blocked" role="alert">
            {codeGate.error}
          </p>
        ) : null}
        <div className="modal-actions">
          <button
            type="button"
            className="btn btn-outline"
            disabled={codeGate.busy}
            onClick={cancelCodeGate}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={codeGate.busy || !codeGate.code.trim()}
            onClick={() => void submitCodeGate()}
          >
            {codeGate.busy ? 'Looking up…' : 'Continue'}
          </button>
        </div>
      </div>
    </div>
  ) : null

  if (simplePrint) {
    return (
      <div className="batch-embed is-simple">
        {lockAlerts}
        <section className="print-simple" aria-label="Print">
          <header className="print-simple-head">
            <p className="print-simple-eyebrow">
              {canDesign ? 'Admin print' : 'Ready to print'}
            </p>
            <h2>{doc.name}</h2>
            <p className="print-simple-lead">
              {canDesign
                ? 'Fill values here to print. You can also edit the label on the canvas (operators cannot).'
                : 'Edit values on the left. The label on the right is preview only.'}
            </p>
          </header>

          {!canPrint && (
            <p className="hint" style={{ color: 'var(--danger, #c44)' }}>
              Your role cannot print.
            </p>
          )}

          <div className="print-entry-card">
            <header className="print-entry-card-head">
              <h3>Enter values</h3>
              <p>Required fields for this label — change before printing</p>
            </header>
            {promptFields.length > 0 ? (
              <div className="print-simple-fields">
                {promptFields.map((f) => renderFormField(f))}
              </div>
            ) : (
              <p className="print-entry-empty">
                No fill-in fields on this template. Choose printer and print
                count below.
              </p>
            )}
          </div>

          <ScanDialog
            open={scanFieldKey !== null}
            target={
              formFields.find((f) => f.key === scanFieldKey)?.label ?? undefined
            }
            allowPlace={false}
            onClose={() => setScanFieldKey(null)}
            onUse={(scanValue) => {
              if (scanFieldKey) {
                const key = scanFieldKey
                setOperatorFields((prev) => ({ ...prev, [key]: scanValue }))
              }
            }}
          />

          <div className="print-entry-card print-entry-card-setup">
            <header className="print-entry-card-head">
              <h3>Print setup</h3>
              <p>Printer and how many labels to send</p>
            </header>

          <label className="field-stack print-field">
            Printer
            <div className="print-printer-pick">
              <select
                className="input input-lg"
                value={
                  relayPrinters.length
                    ? networkPrinterSelectValue
                    : ''
                }
                disabled={!relayPrinters.length}
                onChange={(e) => {
                  const id = e.target.value
                  if (id === '__custom__') {
                    setForceCustomNetwork(true)
                    updateRelay({ printerId: '' })
                    onStatus('Type a printer IP below')
                    return
                  }
                  const picked = relayPrinters.find((p) => p.id === id)
                  if (picked) applySharedPrinter(picked)
                }}
              >
                {!relayPrinters.length ? (
                  <option value="">
                    {relayState.kind === 'checking'
                      ? 'Loading printers…'
                      : 'No printers yet — tap Refresh'}
                  </option>
                ) : (
                  <>
                    {relayPrinters.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.host}:{p.port})
                      </option>
                    ))}
                    <option value="__custom__">Other — type IP…</option>
                  </>
                )}
              </select>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={relayState.kind === 'checking'}
                onClick={() => void refreshFloorPrinters(true)}
                title="Reload printers from the print server"
              >
                {relayState.kind === 'checking' ? '…' : 'Refresh'}
              </button>
            </div>
          </label>

          {(forceCustomNetwork ||
            networkPrinterSelectValue === '__custom__' ||
            !relayPrinters.length) && (
            <label className="field-stack print-field">
              Printer IP
              <input
                className="input input-lg"
                value={host}
                placeholder="10.6.0.22"
                onChange={(e) => {
                  setForceCustomNetwork(true)
                  setHost(e.target.value)
                  if (relayCfg.printerId) updateRelay({ printerId: '' })
                }}
              />
              <span className="hint">
                Prefer picking a named printer above when the list is loaded
              </span>
            </label>
          )}

          {activeNetworkPrinter && !forceCustomNetwork ? (
            <p className="hint print-printer-dest" role="status">
              Sends to {activeNetworkPrinter.name} · {activeNetworkPrinter.host}:
              {activeNetworkPrinter.port}
              {' · '}
              {resolvePrinterDpi()} DPI · {printScalePct}% scale ·{' '}
              {labelsAcross} column{labelsAcross === 1 ? '' : 's'}
              {printRotateDeg
                ? ` · rotate ${printRotateDeg}° CW`
                : ''}
            </p>
          ) : null}

          <label className="field-stack print-field">
            Labels to print
            <input
              className="input input-lg"
              type="number"
              min={1}
              max={MAX_PRINT_COPIES}
              value={opQty}
              onChange={(e) =>
                setOperatorFields((prev) => ({
                  ...prev,
                  copies: e.target.value,
                }))
              }
            />
            <span className="hint">
              {doc.serial
                ? 'How many different running numbers'
                : 'How many physical labels to send'}
            </span>
          </label>

          {doc.serial ? (
            <label className="field-stack print-field print-field-copies-serial">
              Copies per serial
              <input
                className="input input-lg"
                type="number"
                min={1}
                max={MAX_PRINT_COPIES}
                value={opCopiesPerSerial}
                onChange={(e) =>
                  setOperatorFields((prev) => ({
                    ...prev,
                    copies_per_serial: e.target.value,
                  }))
                }
              />
              <span className="hint">
                Same running number on each copy (e.g. 4 → print one serial four
                times). Total: {jobCount} label{jobCount === 1 ? '' : 's'}
              </span>
            </label>
          ) : null}

          <div className="field-stack print-field">
            Label columns
            <div
              className="print-column-toggle"
              role="group"
              aria-label="Label columns on the roll"
            >
              <button
                type="button"
                className="btn btn-outline"
                aria-pressed={labelsAcross === 1}
                onClick={() => {
                  setLabelsAcrossState(1)
                  setLabelsAcross(1)
                }}
              >
                1 column
              </button>
              <button
                type="button"
                className="btn btn-outline"
                aria-pressed={labelsAcross === 2}
                onClick={() => {
                  setLabelsAcrossState(2)
                  setLabelsAcross(2)
                }}
              >
                2 columns
              </button>
            </div>
            <span className="hint">
              {labelsAcross === 2
                ? 'Prints left and right on one feed (side-by-side stock).'
                : 'One label across the printhead.'}
            </span>
          </div>
          {labelsAcross === 2 ? (
            <label className="field-stack print-field">
              Gap between columns (mm)
              <input
                className="input input-lg"
                type="number"
                min={0}
                max={20}
                step={0.5}
                value={columnGapMm}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  const v = Number.isFinite(n) ? n : 2
                  setColumnGapMmState(v)
                  setColumnGapMm(v)
                }}
              />
            </label>
          ) : null}
          </div>

          <label className="field-stack print-field print-rotate-field">
            Rotate when printing
            <select
              className="input input-lg"
              value={printRotateDeg}
              onChange={(e) => {
                const deg = Number(e.target.value) as PrintRotateDeg
                const next =
                  deg === 90 || deg === 180 || deg === 270 ? deg : 0
                setPrintRotateDegState(next)
                setPrintRotateDeg(next)
                onStatus(
                  next === 0
                    ? 'Print rotation off — same as canvas'
                    : `Print rotates ${next}° clockwise (canvas unchanged)`,
                )
              }}
            >
              <option value={0}>0° — same as preview</option>
              <option value={90}>90° CW — for portrait stock</option>
              <option value={180}>180°</option>
              <option value={270}>270° (90° CCW)</option>
            </select>
          </label>

          <p
            className={`print-ready${ready.ok ? ' is-ok' : ' is-blocked'}`}
            role="status"
          >
            {ready.detail}
          </p>

          {easyMode === 'network' &&
          !isTauri() &&
          !isRelayPrintEnabled(relayCfg) ? (
            <button
              type="button"
              className="btn btn-outline print-go-btn"
              disabled={busy || relayState.kind === 'checking'}
              onClick={() => void connectLocalRelay(true)}
            >
              {relayState.kind === 'checking'
                ? 'Connecting…'
                : 'Connect print relay'}
            </button>
          ) : null}

          <button
            type="button"
            className="btn btn-primary print-go-btn print-simple-go"
            disabled={
              busy ||
              !canPrint ||
              !ready.ok ||
              Boolean(printLockBlocked())
            }
            onClick={() => void printEasy()}
          >
            {busy
              ? 'Printing…'
              : !canPrint
                ? 'No print access'
                : printLockBlocked()
                  ? 'Print locked'
                  : `Print ${jobCount} label${jobCount === 1 ? '' : 's'}`}
          </button>

          {canDesign && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setFullPrintPanel(true)}
            >
              More print options…
            </button>
          )}
        </section>
        {codeGateModal}
        {partPickMenu && (
          <PartsQuickPickMenu
            x={partPickMenu.x}
            y={partPickMenu.y}
            activePart={
              operatorFields[partPickMenu.fieldKey] ||
              operatorFields.pt_number ||
              operatorFields.part ||
              operatorFields.sku ||
              undefined
            }
            onClose={() => setPartPickMenu(null)}
            onPick={(part) => {
              applyPartToPrintForm(part, partPickMenu.fieldKey)
              setPartPickMenu(null)
            }}
          />
        )}
      </div>
    )
  }

  return (
    <div className="batch-embed">
      {canDesign && fullPrintPanel && (
        <div className="print-inline-actions" style={{ marginBottom: 8 }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setFullPrintPanel(false)}
          >
            ← Simple print
          </button>
        </div>
      )}
      <PartPickerPanel
        onPickPart={handlePickPart}
        onStatus={onStatus}
        activePart={doc.sampleData.part || doc.sampleData.sku}
      />

      {lockAlerts}
      <section className="data-section" id="print-form">
        <h2>Print form</h2>
        <p className="section-lead">
          {canDesign
            ? 'Prompts before print. Easiest: on Build, select text → Object name (e.g. lot) → tick Req, then Save.'
            : 'Fill these before printing — values merge into every label row.'}
        </p>
        {!canPrint && (
          <p className="hint" style={{ color: 'var(--danger, #c44)' }}>
            Your role cannot print.
          </p>
        )}
        {formFields.map((f) => {
          const value = operatorFields[f.key] ?? ''
          if (f.type === 'checkbox') {
            return (
              <label className="check" key={f.id}>
                <input
                  type="checkbox"
                  checked={value === 'true'}
                  onChange={(e) =>
                    setOperatorFields((prev) => ({
                      ...prev,
                      [f.key]: e.target.checked ? 'true' : 'false',
                    }))
                  }
                />
                {f.label}
                {f.required ? ' *' : ''}
              </label>
            )
          }
          if (f.type === 'select') {
            const opts = (f.options ?? '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
            return (
              <label className="field-stack" key={f.id}>
                {f.label}
                {f.required ? ' *' : ''}
                <select
                  className="input"
                  value={value}
                  onChange={(e) =>
                    setOperatorFields((prev) => ({
                      ...prev,
                      [f.key]: e.target.value,
                    }))
                  }
                >
                  <option value="">—</option>
                  {opts.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </label>
            )
          }
          if (f.type === 'textarea') {
            return (
              <label className="field-stack" key={f.id}>
                {f.label}
                {f.required ? ' *' : ''}
                <textarea
                  className="input"
                  rows={3}
                  value={value}
                  placeholder={f.placeholder}
                  onChange={(e) =>
                    setOperatorFields((prev) => ({
                      ...prev,
                      [f.key]: e.target.value,
                    }))
                  }
                />
              </label>
            )
          }
          return (
            <label className="field-stack" key={f.id}>
              {f.label}
              {f.required ? ' *' : ''}
              <div className="field-with-scan">
                <input
                  className="input"
                  type={
                    f.type === 'number'
                      ? 'number'
                      : f.type === 'date'
                        ? 'date'
                        : 'text'
                  }
                  value={value}
                  placeholder={f.placeholder}
                  onChange={(e) =>
                    setOperatorFields((prev) => ({
                      ...prev,
                      [f.key]: e.target.value,
                    }))
                  }
                />
                {(f.type === 'text' || f.type === 'number') && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    title="Scan a barcode into this field"
                    onClick={() => setScanFieldKey(f.key)}
                  >
                    Scan
                  </button>
                )}
              </div>
            </label>
          )
        })}
        <ScanDialog
          open={scanFieldKey !== null}
          target={
            formFields.find((f) => f.key === scanFieldKey)?.label ?? undefined
          }
          allowPlace={false}
          onClose={() => setScanFieldKey(null)}
          onUse={(scanValue) => {
            if (scanFieldKey) {
              const key = scanFieldKey
              setOperatorFields((prev) => ({ ...prev, [key]: scanValue }))
            }
          }}
        />
        {canDesign && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setEditForm((v) => !v)}
          >
            {editForm ? 'Hide prompt editor' : 'Set print prompts…'}
          </button>
        )}
        {canDesign && editForm && (
          <div className="form-builder">
            <p className="hint">
              Key must match {'{{field}}'} on the label (e.g. qty → {'{{qty}}'}).
              Save the template after editing.
            </p>
            {formFields.map((f, i) => (
              <div key={f.id} className="form-builder-row">
                <input
                  className="input"
                  value={f.label}
                  onChange={(e) => {
                    const next = [...formFields]
                    next[i] = { ...f, label: e.target.value }
                    commitFormFields(next)
                  }}
                  placeholder="Label"
                />
                <input
                  className="input"
                  value={f.key}
                  onChange={(e) => {
                    const next = [...formFields]
                    next[i] = {
                      ...f,
                      key: e.target.value.replace(/\s+/g, '_'),
                    }
                    commitFormFields(next)
                  }}
                  placeholder="field_key"
                />
                <select
                  className="input"
                  value={f.type}
                  onChange={(e) => {
                    const next = [...formFields]
                    next[i] = {
                      ...f,
                      type: e.target.value as PrintFormField['type'],
                    }
                    commitFormFields(next)
                  }}
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="select">Select</option>
                  <option value="checkbox">Checkbox</option>
                  <option value="date">Date</option>
                  <option value="textarea">Text area</option>
                </select>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={Boolean(f.required)}
                    onChange={(e) => {
                      const next = [...formFields]
                      next[i] = { ...f, required: e.target.checked }
                      commitFormFields(next)
                    }}
                  />
                  Req
                </label>
                {f.type === 'select' && (
                  <input
                    className="input"
                    value={f.options ?? ''}
                    placeholder="opt1,opt2"
                    onChange={(e) => {
                      const next = [...formFields]
                      next[i] = { ...f, options: e.target.value }
                      commitFormFields(next)
                    }}
                  />
                )}
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() => {
                    commitFormFields(formFields.filter((x) => x.id !== f.id))
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                const added = newFormField()
                const next = [...formFields, added]
                commitFormFields(next)
                setOperatorFields((prev) => ({
                  ...prev,
                  ...initialFormValues([added]),
                }))
              }}
            >
              + Add field
            </button>
          </div>
        )}
      </section>

      <section className="print-control">
        <header className="print-control-head">
          <h2 className="print-control-title">Print</h2>
          <p className="print-control-summary">
            <span className="print-chip">{jobCount} label{jobCount === 1 ? '' : 's'}</span>
            <span className="print-chip">
              {csvRows.length ? 'CSV data' : 'Sample data'}
            </span>
            <span className="print-chip">{printerLang.toUpperCase()}</span>
            {labelsAcross > 1 ? (
              <span className="print-chip">{labelsAcross} across</span>
            ) : null}
            {nextSerialFormatted && (
              <span className="print-chip">Next SN {nextSerialFormatted}</span>
            )}
            {selectedPrinter && (
              <span className="print-chip">
                {selectedPrinter.brand} {selectedPrinter.model}
              </span>
            )}
          </p>
        </header>

        <label className="field-stack print-field">
          How to print
          <select
            className="input input-lg"
            value={easyMode}
            onChange={(e) =>
              setEasyPrintMode(e.target.value as typeof easyMode)
            }
          >
            <option value="network">Network — printer IP (port 9100)</option>
            <option value="driver">Installed OS / Zebra driver</option>
            <option value="browser">Zebra Browser Print</option>
            <option value="pdf">Save PDF (print later)</option>
          </select>
        </label>

        {easyMode === 'network' && (
          <div className="print-field-stack">
            {relayPrinters.length > 0 ? (
              <label className="field-stack print-field">
                Printer
                <select
                  className="input input-lg"
                  value={networkPrinterSelectValue}
                  onChange={(e) => {
                    const id = e.target.value
                    if (id === '__custom__') {
                      setForceCustomNetwork(true)
                      updateRelay({ printerId: '' })
                      onStatus('Type a printer IP below')
                      return
                    }
                    const picked = relayPrinters.find((p) => p.id === id)
                    if (picked) applySharedPrinter(picked)
                  }}
                >
                  {relayPrinters.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.host}:{p.port})
                    </option>
                  ))}
                  <option value="__custom__">Other — type IP…</option>
                </select>
              </label>
            ) : relayCfg.url ? (
              <div className="print-inline-actions">
                <p className="hint" role="status">
                  No shared printers yet — add them on the master relay, or type
                  an IP below.
                </p>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void testRelay(relayCfg, true)}
                >
                  Refresh printers
                </button>
              </div>
            ) : null}

            {activeNetworkPrinter && !showCustomNetworkIp ? (
              <p className="hint print-printer-dest" role="status">
                Sends to <strong>{activeNetworkPrinter.host}</strong>:
                {activeNetworkPrinter.port}
                {' · '}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setForceCustomNetwork(true)
                    updateRelay({ printerId: '' })
                  }}
                >
                  Use different IP
                </button>
              </p>
            ) : null}

            {showCustomNetworkIp ? (
              <>
                <label className="field-stack print-field">
                  Printer IP
                  <input
                    className="input input-lg"
                    value={host}
                    placeholder="10.6.0.22"
                    onChange={(e) => {
                      setForceCustomNetwork(true)
                      setHost(e.target.value)
                      if (relayCfg.printerId) updateRelay({ printerId: '' })
                    }}
                  />
                </label>
                <label className="field-stack print-field">
                  Port
                  <input
                    className="input input-lg"
                    type="number"
                    value={port}
                    onChange={(e) => {
                      setForceCustomNetwork(true)
                      setPort(Number(e.target.value) || 9100)
                      if (relayCfg.printerId) updateRelay({ printerId: '' })
                    }}
                  />
                </label>
              </>
            ) : null}
          </div>
        )}

        {easyMode === 'driver' && (
          <div className="print-field-stack">
            {!isTauri() ? (
              <div className="print-ready is-blocked" role="status">
                <strong>OS printer requires the desktop app.</strong>
                <br />
                Installed Zebra/OS drivers are only visible inside Tauri — not in
                a normal browser (localhost:1420 or Cloudflare).
                <br />
                On this Mac: run <code>npm run tauri:dev</code>, or open the
                built app from <code>npm run tauri:build</code>. Until then use
                Network + central server, Browser Print, or PDF.
              </div>
            ) : null}
            <label className="field-stack print-field">
              Installed printer
              <select
                className="input input-lg"
                value={
                  resolveOsPrinterName(osPrinterName, osPrinters) ??
                  osPrinterName.trim()
                }
                disabled={!isTauri()}
                onChange={(e) => {
                  const name = e.target.value
                  setOsPrinterNameState(name)
                  setOsPrinterName(name)
                  if (name) {
                    detectFromName(name, { soft: false, announce: true })
                  }
                }}
              >
                <option value="">— Select printer —</option>
                {osPrinterName.trim() &&
                  !osPrinters.includes(osPrinterName.trim()) &&
                  !resolveOsPrinterName(osPrinterName, osPrinters) && (
                    <option value={osPrinterName.trim()}>
                      {osPrinterName.trim()} (not in list — Refresh)
                    </option>
                  )}
                {osPrinters.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <div className="print-inline-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={!isTauri()}
                onClick={() => void refreshOsPrinters()}
              >
                Refresh OS printers
              </button>
              <button
                type="button"
                className="btn btn-subtle"
                onClick={() => setShowDriverSetup((v) => !v)}
              >
                {showDriverSetup ? 'Hide setup' : 'Install driver…'}
              </button>
            </div>
            {isTauri() && osPrintersLoaded && osPrinters.length === 0 ? (
              <p className="print-help">
                No queues yet. Mac: System Settings → Printers &amp; Scanners →
                add ZT510 (name may be ZT510, Zebra_ZT510, or ZDesigner_ZT510).
                Then Refresh OS printers.
              </p>
            ) : null}
          </div>
        )}

        {easyMode === 'browser' && (
          <p className="print-help">
            Keep Zebra Browser Print running, then press Print.
          </p>
        )}

        {easyMode === 'pdf' && (
          <p className="print-help">
            Saves a PDF you can open and print with any printer.
          </p>
        )}

        <div className="print-field-stack print-field-stack-2">
          <label className="field-stack print-field">
            Labels to print
            <input
              className="input input-lg"
              type="number"
              min={1}
              max={MAX_PRINT_COPIES}
              value={opQty}
              onChange={(e) =>
                setOperatorFields((prev) => ({
                  ...prev,
                  copies: e.target.value,
                }))
              }
            />
            <span className="hint">
              {doc.serial
                ? 'Different running numbers (serials)'
                : `Max ${MAX_PRINT_COPIES.toLocaleString()} — physical labels only (not QUANTITY on the label).`}
            </span>
          </label>
          {doc.serial ? (
            <label className="field-stack print-field print-field-copies-serial">
              Copies per serial
              <input
                className="input input-lg"
                type="number"
                min={1}
                max={MAX_PRINT_COPIES}
                value={opCopiesPerSerial}
                onChange={(e) =>
                  setOperatorFields((prev) => ({
                    ...prev,
                    copies_per_serial: e.target.value,
                  }))
                }
              />
              <span className="hint">
                Same running number × N. Total physical: {jobCount}
              </span>
            </label>
          ) : (
            <label className="field-stack print-field">
              Language
              <select
                className="input input-lg"
                value={printerLang}
                onChange={(e) => {
                  const v = e.target.value as PrinterLanguage
                  setPrinterLangState(v)
                  setPrinterLanguage(v)
                }}
              >
                <option value="zpl">ZPL (Zebra)</option>
                <option value="tspl">TSPL (TSC/Godex)</option>
              </select>
            </label>
          )}
        </div>
        {doc.serial ? (
          <div className="print-field-stack print-field-stack-2">
            <label className="field-stack print-field">
              Language
              <select
                className="input input-lg"
                value={printerLang}
                onChange={(e) => {
                  const v = e.target.value as PrinterLanguage
                  setPrinterLangState(v)
                  setPrinterLanguage(v)
                }}
              >
                <option value="zpl">ZPL (Zebra)</option>
                <option value="tspl">TSPL (TSC/Godex)</option>
              </select>
            </label>
          </div>
        ) : null}

        <div className="print-field-stack print-field-stack-2">
          <label className="field-stack print-field">
            Printer DPI
            <select
              className="input input-lg"
              value={doc.dpi === 600 ? 600 : doc.dpi === 300 ? 300 : 203}
              onChange={(e) => {
                const dpi = Number(e.target.value) as 203 | 300 | 600
                onDocChange({ dpi })
                onStatus(
                  dpi === 300
                    ? 'DPI set to 300 — use if print looks too small on a 300 DPI head'
                    : `DPI set to ${dpi}`,
                )
              }}
            >
              <option value={203}>203 DPI</option>
              <option value={300}>300 DPI</option>
              <option value={600}>600 DPI</option>
            </select>
          </label>
          <label className="field-stack print-field">
            Print scale
            <select
              className="input input-lg"
              value={printScalePct}
              onChange={(e) => {
                const pct = Number(e.target.value) || 100
                setPrintScalePctState(pct)
                setPrintScalePct(pct)
              }}
            >
              <option value={100}>100% — exact mm</option>
              <option value={125}>125%</option>
              <option value={150}>150% — closer to screen</option>
              <option value={175}>175%</option>
              <option value={200}>200%</option>
            </select>
          </label>
          <label className="field-stack print-field">
            Print rotation
            <select
              className="input input-lg"
              value={printRotateDeg}
              onChange={(e) => {
                const deg = Number(e.target.value) as PrintRotateDeg
                const next =
                  deg === 90 || deg === 180 || deg === 270 ? deg : 0
                setPrintRotateDegState(next)
                setPrintRotateDeg(next)
                onStatus(
                  next === 0
                    ? 'Print rotation off — same as canvas'
                    : `Print rotates ${next}° clockwise (canvas unchanged)`,
                )
              }}
            >
              <option value={0}>As designed (0°)</option>
              <option value={90}>
                90° CW — landscape design → portrait stock
              </option>
              <option value={180}>180°</option>
              <option value={270}>90° CCW (270°)</option>
            </select>
          </label>
        </div>
        <p className="print-help">
          Preview is zoomed on screen. If print still looks small, try{' '}
          <strong>300 DPI</strong> and/or <strong>150%</strong> scale.
          Designed landscape but stock feeds tall? Use{' '}
          <strong>Print rotation 90° CW</strong>.
        </p>

        <div className="field-stack print-field">
          Label columns
          <div
            className="print-column-toggle"
            role="group"
            aria-label="Label columns on the roll"
          >
            <button
              type="button"
              className="btn btn-outline"
              aria-pressed={labelsAcross === 1}
              onClick={() => {
                setLabelsAcrossState(1)
                setLabelsAcross(1)
              }}
            >
              1 column
            </button>
            <button
              type="button"
              className="btn btn-outline"
              aria-pressed={labelsAcross === 2}
              onClick={() => {
                setLabelsAcrossState(2)
                setLabelsAcross(2)
              }}
            >
              2 columns
            </button>
          </div>
        </div>
        {labelsAcross === 2 ? (
          <>
            <label className="field-stack print-field">
              Gap between columns (mm)
              <input
                className="input input-lg"
                type="number"
                min={0}
                max={20}
                step={0.5}
                value={columnGapMm}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  const v = Number.isFinite(n) ? n : 2
                  setColumnGapMmState(v)
                  setColumnGapMm(v)
                }}
              />
            </label>
            <p className="print-help">
              Prints left and right on one feed. With 1 copy, the same label fills
              both columns.
            </p>
          </>
        ) : null}

        <p
          className={`print-ready${ready.ok ? ' is-ok' : ' is-blocked'}`}
          role="status"
        >
          {ready.detail}
        </p>

        {easyMode === 'network' &&
        !isTauri() &&
        !isRelayPrintEnabled(relayCfg) ? (
          <button
            type="button"
            className="btn btn-outline print-go-btn"
            disabled={busy || relayState.kind === 'checking'}
            onClick={() => void connectLocalRelay(true)}
          >
            {relayState.kind === 'checking'
              ? 'Connecting…'
              : `Connect local relay (${LOCAL_RELAY_URL.replace(/^https?:\/\//, '')})`}
          </button>
        ) : null}

        <button
          type="button"
          className="btn btn-outline print-go-btn"
          disabled={busy || previewBusy}
          onClick={() => void openPrintPreview()}
        >
          {previewBusy ? 'Building preview…' : 'Print preview'}
        </button>

        <button
          type="button"
          className="btn btn-primary print-go-btn"
          disabled={
            busy ||
            !canPrint ||
            !ready.ok ||
            Boolean(printLockBlocked())
          }
          onClick={() => void printEasy()}
        >
          {busy
            ? 'Printing…'
            : !canPrint
              ? 'No print access'
              : printLockBlocked()
                ? 'Print locked'
                : `Print ${jobCount} label${jobCount === 1 ? '' : 's'}`}
        </button>
      </section>

      {codeGate ? (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !codeGate.busy) cancelCodeGate()
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="print-code-title"
          >
            <header className="modal-header">
              <h2 id="print-code-title">Employee ID</h2>
              <button
                type="button"
                className="btn btn-subtle"
                disabled={codeGate.busy}
                onClick={cancelCodeGate}
              >
                Cancel
              </button>
            </header>
            <p className="section-lead">
              Enter a valid employee ID from the Ramko employee list. Printing
              is blocked if the ID is missing or not found — your name is
              recorded on the shared print log.
            </p>
            <label className="field-stack">
              Employee ID
              <input
                className="input"
                type="text"
                inputMode="numeric"
                autoFocus
                autoComplete="off"
                placeholder="e.g. 361"
                value={codeGate.code}
                disabled={codeGate.busy}
                onChange={(e) =>
                  setCodeGate((g) =>
                    g ? { ...g, code: e.target.value, error: null } : g,
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void submitCodeGate()
                  }
                  if (e.key === 'Escape' && !codeGate.busy) cancelCodeGate()
                }}
              />
            </label>
            {codeGate.error ? (
              <p className="govern-note is-blocked" role="alert">
                {codeGate.error}
              </p>
            ) : null}
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={codeGate.busy}
                onClick={cancelCodeGate}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={codeGate.busy || !codeGate.code.trim()}
                onClick={() => void submitCodeGate()}
              >
                {codeGate.busy ? 'Looking up…' : 'Continue'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {printPreview ? (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) closePrintPreview()
          }}
        >
          <div
            className="modal print-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="print-preview-title"
          >
            <header className="modal-header">
              <h2 id="print-preview-title">Print preview</h2>
              <button
                type="button"
                className="btn btn-subtle"
                onClick={closePrintPreview}
              >
                Close
              </button>
            </header>
            <p className="section-lead">
              One printer frame · {labelsAcross} column
              {labelsAcross === 1 ? '' : 's'} · {printScalePct}% scale ·{' '}
              {doc.dpi} DPI · {printPreview.widthMm.toFixed(1)}×
              {printPreview.heightMm.toFixed(1)} mm
            </p>
            <div className="print-preview-stage">
              <img
                src={printPreview.url}
                alt="Print preview"
                className="print-preview-img"
                style={{
                  width: `min(100%, ${printPreview.widthMm * 3.2}px)`,
                }}
              />
            </div>
            <p className="print-help">
              Adjust DPI / Print scale / columns, preview again, then print when
              it looks right. Zebra fonts may still differ slightly from this
              preview.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={previewBusy}
                onClick={() => void openPrintPreview()}
              >
                Refresh preview
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !ready.ok || Boolean(printLockBlocked())}
                onClick={() => {
                  closePrintPreview()
                  void printEasy()
                }}
              >
                Print now
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <section className="data-section">
        <h2>Master server</h2>
        <p className="section-lead">
          <strong>Controlled serial numbers live in the cloud</strong> (Firebase /
          Google) — stations do <em>not</em> need this Mac. The optional URL
          below is only for LAN printer relay. Auto-detect tries{' '}
          {LOCAL_RELAY_URL}
          {builtInMasterUrl() ? (
            <>
              {' '}
              then the shared default (<code>{builtInMasterUrl()}</code>)
            </>
          ) : null}
          .
        </p>
        <label className="field-stack">
          Master server URL
          <input
            className="input input-lg"
            value={relayCfg.url}
            placeholder={builtInMasterUrl() || LOCAL_RELAY_URL}
            disabled={
              isMasterLocked(relayCfg) && !can(effectiveSession(), 'manageUsers')
            }
            onChange={(e) => setRelayCfg({ ...relayCfg, url: e.target.value })}
            onBlur={(e) => {
              const next = updateRelay({ url: e.target.value })
              if (next.url) void testRelay(next, false)
            }}
          />
        </label>
        {!relayCfg.url ? (
          <div className="print-inline-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => void connectLocalRelay(true)}
            >
              Connect local relay
            </button>
            {builtInMasterUrl() ? (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  const next = updateRelay({ url: builtInMasterUrl() })
                  void testRelay(next, true)
                }}
              >
                Use Ramko master
              </button>
            ) : null}
          </div>
        ) : null}
        <label className="field-stack">
          Token (only if the relay was started with one)
          <input
            className="input"
            type="password"
            value={relayCfg.token}
            placeholder="optional"
            disabled={
              isMasterLocked(relayCfg) && !can(effectiveSession(), 'manageUsers')
            }
            onChange={(e) => setRelayCfg({ ...relayCfg, token: e.target.value })}
            onBlur={(e) => updateRelay({ token: e.target.value })}
          />
        </label>
        <div className="print-inline-actions">
          <button
            type="button"
            className="btn btn-outline"
            disabled={!relayCfg.url || relayState.kind === 'checking'}
            onClick={() => void testRelay(updateRelay({}), true)}
          >
            {relayState.kind === 'checking' ? 'Testing…' : 'Test connection'}
          </button>
          <span className="hint">This station: {relayCfg.station || stationName()}</span>
        </div>
        {relayState.kind === 'ok' || relayState.kind === 'down' ? (
          <p
            className={`print-ready ${relayState.kind === 'ok' ? 'is-ok' : 'is-blocked'}`}
            role="status"
          >
            {relayState.detail}
          </p>
        ) : (
          <p
            className={`hint${relayCfg.url ? '' : ' print-ready is-blocked'}`}
            role="status"
          >
            {relayState.detail || masterStatusLabel('unlinked', relayCfg)}
          </p>
        )}
        {relayCfg.url && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={relayCfg.printViaRelay}
                onChange={(e) => updateRelay({ printViaRelay: e.target.checked })}
              />
              Print through the relay (no desktop app needed)
            </label>
            {relayPrinters.length > 0 ? (
              <p className="hint">
                {relayPrinters.length} shared printer
                {relayPrinters.length === 1 ? '' : 's'} — pick one under{' '}
                <strong>Print → Printer</strong> above
                {activeNetworkPrinter
                  ? ` (now: ${activeNetworkPrinter.name})`
                  : ''}
                .
              </p>
            ) : null}
            <p className="print-control-summary">
              <span className="print-chip">
                {controlled
                  ? 'Controlled — always from server · exclusive edit · cloud serials'
                  : 'Master linked — serial numbers still come from cloud (never local)'}
              </span>
            </p>
            {can(effectiveSession(), 'manageUsers') && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean(relayCfg.masterLocked)}
                  onChange={(e) => {
                    updateRelay({ masterLocked: e.target.checked })
                    onStatus(
                      e.target.checked
                        ? 'Master URL locked — only admin can change it'
                        : 'Master URL unlocked',
                    )
                  }}
                />
                Lock master URL (admin only — non-admins cannot point elsewhere)
              </label>
            )}
            <p className="hint">
              Auto-increment serials always allocate from the cloud master.
              Offline = print blocked (no local fallback).
            </p>
          </>
        )}
      </section>

      <section className="data-section">
        <h2>Serialization</h2>
        <p className="section-lead">
          Durable sequence — every printed barcode gets the next number. Never
          repeats after reload.
        </p>
        <p className="print-control-summary">
          <span className="print-chip">
            {serial
              ? 'Cloud serial master (Firestore) — never stored in this browser'
              : 'Serial off — enable below for never-repeat barcodes'}
          </span>
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={Boolean(serial)}
            onChange={(e) => {
              if (!e.target.checked) {
                onDocChange({ serial: undefined })
                return
              }
              // Seed display only — cloud issues the real next at print time.
              const start = peekDocNextSerial({
                ...doc,
                serial: defaultSerialConfig(),
              })
              onDocChange({
                serial: defaultSerialConfig({ start: start ?? 1 }),
              })
              void (async () => {
                const { refreshCloudPeek } = await import('../lib/serial')
                const n = await refreshCloudPeek({
                  ...doc,
                  serial: defaultSerialConfig({ start: start ?? 1 }),
                })
                if (n != null) {
                  setCentralNext(n)
                  onDocChange({
                    serial: defaultSerialConfig({ start: n }),
                  })
                }
              })()
            }}
          />
          Auto-increment 7-digit serial (cloud · never repeats · 0000001…)
        </label>
        {serial && (
          <>
            {centralSerials && nextSerial === null ? (
              <div className="print-inline-actions">
                <span className="hint" role="status">
                  Cloud master issues the next number at print time (no Mac).
                </span>
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() => {
                    void (async () => {
                      const { refreshCloudPeek } = await import('../lib/serial')
                      const n = await refreshCloudPeek(doc)
                      setCentralNext(n)
                    })()
                  }}
                >
                  Refresh cloud counter
                </button>
              </div>
            ) : (
              <p className="print-ready is-ok" role="status">
                Next number to print:{' '}
                <strong>{nextSerialFormatted ?? String(serial.start)}</strong>
                {jobCount > 1
                  ? ` → ${formatSerialValue(
                      serial,
                      (nextSerial ?? serial.start) + (jobCount - 1) * serial.step,
                    )} (${jobCount} labels)`
                  : null}
                {centralSerials
                  ? ' — another station may take it first'
                  : null}
              </p>
            )}
            <label className="field-stack">
              Currently at (last used){centralSerials ? ' — admin reset only' : ''}
              <input
                className="input input-lg"
                type="number"
                min={0}
                disabled={centralSerials && (!canManageCentralSerials || !confirmCentralReset)}
                value={
                  currentlyAtDraft ??
                  String(
                    Math.max(0, (nextSerial ?? serial.start) - (serial.step || 1)),
                  )
                }
                onChange={(e) => setCurrentlyAtDraft(e.target.value)}
                onBlur={() => {
                  if (currentlyAtDraft === null) return
                  if (
                    centralSerials &&
                    (!canManageCentralSerials || !confirmCentralReset)
                  ) {
                    setCurrentlyAtDraft(null)
                    return
                  }
                  const at = Math.max(0, Number(currentlyAtDraft) || 0)
                  const next = at + (serial.step || 1)
                  setCurrentlyAtDraft(null)
                  void setJobNextSerial(doc, next, { controlled })
                    .then((synced) => {
                      if (centralSerials) setCentralNext(next)
                      else onDocChange({ serial: synced ?? { ...serial, start: next } })
                      setConfirmCentralReset(false)
                      onStatus(
                        `Serial continues from ${formatSerialValue(serial, next)}${
                          centralSerials ? ' for every station' : ''
                        }`,
                      )
                    })
                    .catch((err: unknown) => {
                      onStatus(
                        err instanceof Error
                          ? `Counter not changed — ${err.message}`
                          : 'Counter not changed',
                      )
                    })
                }}
              />
            </label>
            {centralSerials && (
              <div className="govern-note">
                <strong>Counter reset is restricted</strong>
                <p>
                  Only an admin can change a Controlled counter. This can cause
                  duplicate serials if set backwards; the change is audit logged
                  on the central relay.
                </p>
                {canManageCentralSerials ? (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={confirmCentralReset}
                      onChange={(e) => setConfirmCentralReset(e.target.checked)}
                    />
                    I understand this changes the central counter for every station
                  </label>
                ) : (
                  <p className="hint">Ask an admin to reset this counter.</p>
                )}
              </div>
            )}
            <p className="hint">
              Enter the number you are at now, then leave the field. Next print
              uses the following value and advances permanently.
            </p>
            <div className="row2">
              <label className="field-stack">
                Field
                <input
                  className="input"
                  value={serial.field}
                  onChange={(e) =>
                    onDocChange({
                      serial: {
                        ...serial,
                        field: e.target.value.trim() || 'serial',
                      },
                    })
                  }
                />
              </label>
              <label className="field-stack">
                Prefix
                <input
                  className="input"
                  value={serial.prefix ?? ''}
                  placeholder="optional"
                  onChange={(e) =>
                    onDocChange({
                      serial: {
                        ...serial,
                        prefix: e.target.value || undefined,
                      },
                    })
                  }
                />
              </label>
            </div>
            <div className="row2">
              <label className="field-stack">
                Digits (pad)
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={12}
                  title={`Default ${DEFAULT_SERIAL_PAD} → 0000001`}
                  value={serial.pad}
                  onChange={(e) =>
                    onDocChange({
                      serial: {
                        ...serial,
                        pad: Math.max(1, Number(e.target.value) || DEFAULT_SERIAL_PAD),
                      },
                    })
                  }
                />
              </label>
              <label className="field-stack">
                Step
                <input
                  className="input"
                  type="number"
                  value={serial.step}
                  onChange={(e) =>
                    onDocChange({
                      serial: {
                        ...serial,
                        step: Math.max(1, Number(e.target.value) || 1),
                      },
                    })
                  }
                />
              </label>
            </div>
            <label className="field-stack">
              Or set next number directly
              <input
                className="input"
                type="number"
                min={0}
                value={nextSerial ?? serial.start}
                // Cloud counters commit on blur via "Currently at" instead —
                // one request per keystroke would fight other stations.
                readOnly
              />
              <span className="hint">
                Cloud counter — read-only except for a confirmed admin reset below.
              </span>
            </label>
            <p className="hint">
              Put {'{{'}
              {serial.field}
              {'}}'} on text/barcode elements. Copies get consecutive numbers.
            </p>
          </>
        )}
      </section>

      <section className="data-section">
        <h2>Data</h2>
        <p className="section-lead">
          Load a spreadsheet, then print with the button above.
        </p>
        <div className="stack-btns">
          <label className="btn btn-secondary file-btn wide">
            Load CSV / Excel
            <input
              type="file"
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) loadDataFile(f)
                e.target.value = ''
              }}
            />
          </label>
        </div>
        <a className="link" href="/sample-batch.csv" download>
          Download sample CSV
        </a>
        <p className="hint">
          {csvRows.length
            ? `${csvRows.length} rows · ${headers.join(', ')}`
            : 'No file loaded — sample data + serial'}
        </p>
        <div className="row2">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={previewIndex <= 0}
            onClick={() => setPreview(previewIndex - 1)}
          >
            Prev
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={previewIndex >= mergedRows.length - 1}
            onClick={() => setPreview(previewIndex + 1)}
          >
            Next
          </button>
        </div>
        <p className="hint center">
          Preview {previewIndex + 1} / {mergedRows.length}
        </p>
      </section>

      <section>
        <h2>Data fields</h2>
        <p className="hint">
          Click to insert {'{{field}}'} into the selected text or barcode.
        </p>
        <div className="data-field-chips">
          {dataFields.map((field) => (
            <button
              key={field}
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onInsertField(field)}
            >
              {`{{${field}}}`}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2>Printer model</h2>
        <p className="hint">
          Sets language + DPI. Use <strong>Print</strong> at the top to send jobs.
        </p>
        <label className="field-stack">
          Model
          <select
            className="input"
            value={printerId}
            onChange={(e) => {
              const p = findPrinter(e.target.value)
              if (p) applyCatalogPrinter(p)
            }}
          >
            <optgroup label="Most popular">
              {popularPrinters().map((p) => (
                <option key={p.id} value={p.id}>
                  {p.brand} {p.model} ({p.language}, {p.dpi} DPI)
                </option>
              ))}
            </optgroup>
            <optgroup label="All catalog">
              {allPrinters().map((p) => (
                <option key={`all-${p.id}`} value={p.id}>
                  {p.brand} {p.model}
                  {p.custom ? ' · mine' : ''}
                </option>
              ))}
            </optgroup>
          </select>
          {selectedPrinter && (
            <span className="hint">{selectedPrinter.notes}</span>
          )}
        </label>

        {(showDriverSetup || easyMode === 'driver') && (
          <div className="zebra-driver-box">
            <AddDriverPanel
              selectedId={printerId}
              onSelectPrinter={(p) => {
                applyCatalogPrinter(p)
                setEasyPrintMode('driver')
              }}
              osPrinters={osPrinters}
              osPrinterName={osPrinterName}
              onOsPrinterName={(name) => {
                setOsPrinterNameState(name)
                setOsPrinterName(name)
                if (name) {
                  setEasyPrintMode('driver')
                  detectFromName(name, { soft: false, announce: true })
                }
              }}
              onRefreshOsPrinters={() => void refreshOsPrinters()}
              onStatus={onStatus}
            />
          </div>
        )}

        <button
          type="button"
          className="btn btn-subtle btn-sm"
          onClick={() => setShowAdvancedPrint((v) => !v)}
        >
          {showAdvancedPrint ? 'Hide advanced print' : 'Advanced print options'}
        </button>

        {showAdvancedPrint && (
          <div className="advanced-print">
            <p className="hint">{LANGUAGE_HINTS[printerLang]}</p>
            <label className="field-stack">
              Connection (auto-dispatch)
              <select
                className="input"
                value={printerConn}
                onChange={(e) => {
                  const v = e.target.value as PrinterConnection
                  setPrinterConnState(v)
                  setPrinterConnection(v)
                  if (v === 'os-driver') setEasyMode('driver')
                  else if (v === 'browser-print') setEasyMode('browser')
                  else if (v === 'network' || v === 'auto') setEasyMode('network')
                }}
              >
                <option value="auto">
                  Auto (OS driver → TCP → USB → Browser Print)
                </option>
                <option value="os-driver">OS / Zebra driver</option>
                <option value="network">Network IP only</option>
                <option value="usb-serial">USB serial only</option>
                <option value="browser-print">Browser Print only</option>
              </select>
            </label>
            {isWebSerialSupported() && (
              <label className="field-stack">
                USB serial baud
                <input
                  className="input"
                  type="number"
                  value={serialBaud}
                  onChange={(e) => {
                    const b = Number(e.target.value) || 9600
                    setSerialBaudState(b)
                    setSerialBaud(b)
                  }}
                />
              </label>
            )}
            <div className="stack-btns">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => void printSmart()}
              >
                Auto-dispatch print ({jobCount})
              </button>
              {isWebSerialSupported() && (
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={busy}
                  onClick={() => void printUsbSerial()}
                >
                  USB serial
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                onClick={() => void downloadZpl()}
              >
                Download ZPL
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                onClick={() => void downloadTspl()}
              >
                Download TSPL
              </button>
            </div>
          </div>
        )}
      </section>

      <section>
        <h2>Recent prints</h2>
        {!log.length && <p className="hint">No jobs yet.</p>}
        <ul className="log-list">
          {log.slice(0, 12).map((e) => (
            <li key={e.id}>
              <div>
                <strong>{e.copies}×</strong> {e.method}
                <span className="muted">
                  {' '}
                  · {new Date(e.at).toLocaleString()}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busy}
                onClick={() => reprint(e)}
              >
                Reprint
              </button>
            </li>
          ))}
        </ul>
        {!!log.length && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              clearPrintLog()
              setLog([])
              onStatus('Print log cleared')
            }}
          >
            Clear log
          </button>
        )}
      </section>

      <details className="more-tools">
        <summary>More tools — GS1, watch folder, API, test print</summary>

        <Gs1Helper
          sampleData={doc.sampleData}
          onApplyToBarcode={onApplyBarcodeValue}
          onStatus={onStatus}
        />

        <div className="more-tools-block">
          <h3>Test print</h3>
          <div className="stack-btns">
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy}
              onClick={() => proveZpl(false)}
            >
              Validate ZPL
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || !isTauri()}
              onClick={() => proveZpl(true)}
            >
              Send test label (TCP)
            </button>
          </div>
        </div>

        <div className="more-tools-block">
          <h3>Watch folder</h3>
          <label className="field-stack">
            Folder path
            <input
              className="input"
              value={watchPath}
              placeholder="/Users/you/Labels/in"
              onChange={(e) => setWatchPath(e.target.value)}
              disabled={!isTauri()}
            />
          </label>
          <div className="stack-btns">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!isTauri()}
              onClick={toggleWatch}
            >
              {watching ? 'Stop watching' : 'Start watching'}
            </button>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={keepInPlace}
              onChange={(e) => setKeepInPlace(e.target.checked)}
              disabled={!isTauri()}
            />
            Keep files in place
          </label>
        </div>

        <div className="more-tools-block">
          <h3>REST print API</h3>
          <label className="field-stack">
            Listen port
            <input
              className="input"
              type="number"
              value={apiPort}
              onChange={(e) => setApiPort(Number(e.target.value) || 17890)}
              disabled={!isTauri() || apiOn}
            />
          </label>
          <div className="stack-btns">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!isTauri()}
              onClick={toggleApi}
            >
              {apiOn ? 'Stop API' : 'Start API'}
            </button>
          </div>
          <p className="hint">
            POST http://127.0.0.1:{apiPort}/v1/print
          </p>
        </div>
      </details>
    </div>
  )
}

function applyOperator(
  row: DataRow,
  fields: Record<string, string>,
): DataRow {
  const next: DataRow = { ...row }
  for (const [key, value] of Object.entries(fields)) {
    // Print-count fields only — never draw onto QUANTITY / {{qty}}.
    const k = key.toLowerCase()
    if (k === 'copies' || k === 'copies_per_serial') continue
    if (value.trim()) next[key] = value.trim()
  }
  // Parts-in-box aliases for the label (not labels-to-print).
  const onLabel =
    (next.quantity || next.QUANTITY || next.qty || next.qty_on_label || '').trim()
  if (onLabel) {
    next.quantity = onLabel
    next.QUANTITY = onLabel
    next.qty = onLabel
  }
  // Always live at print/preview — day boundary 06:00 (see datetime.ts).
  next.julian = currentJulianYyDdd()
  return next
}

/** Repeat each row `qty` times (operator copies). Min 1, max MAX_PRINT_COPIES. */
function expandByQty(rows: DataRow[], qtyStr: string): DataRow[] {
  const n = parsePrintCopies(qtyStr)
  if (n === 1) return rows
  const out: DataRow[] = []
  for (const row of rows) {
    for (let i = 0; i < n; i++) out.push(row)
  }
  return out
}

function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'ramko-label'
  )
}
