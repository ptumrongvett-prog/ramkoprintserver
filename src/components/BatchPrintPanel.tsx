import { useEffect, useMemo, useRef, useState } from 'react'
import type { DataRow, LabelDocument } from '../types/label'
import { parseCsv } from '../lib/csv'
import { parseSpreadsheet } from '../lib/excel'
import {
  allocateJobSerials,
  buildRowData,
  formatSerialValue,
  peekDocCentralNext,
  peekDocNextSerial,
  setDocNextSerial,
  setJobNextSerial,
} from '../lib/serial'
import { batchToZpl } from '../lib/zpl'
import { batchToTspl } from '../lib/tspl'
import {
  downloadBlob,
  downloadText,
  exportBatchPdf,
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
  masterProbeCandidates,
  masterStatusLabel,
  saveRelayConfig,
  stationName,
  usesControlledSerials,
  type RelayConfig,
  type RelayPrinter,
} from '../lib/relay'
import { can, effectiveSession } from '../lib/accessControl'
import {
  getOsPrinterName,
  getPrinterConnection,
  getPrinterLanguage,
  getSerialBaud,
  LANGUAGE_HINTS,
  resolvePrinterConnection,
  setOsPrinterName,
  setPrinterConnection,
  setPrinterLanguage,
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
import {
  recordPrintEvent,
  setTemplatePrintLockStatus,
  PrintLockConflictError,
} from '../lib/printLock'
import {
  initialFormValues,
  loadPrintForm,
  newFormField,
  savePrintForm,
  validateFormValues,
  type PrintFormField,
} from '../lib/printForms'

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
  /** Rows pushed from ERP connector (Govern tab). */
  externalRows?: DataRow[] | null
  /** Who/what/when for Govern audit trail (+ research meta on the master) */
  onAudit?: (
    action: 'print' | 'reprint',
    detail: string,
    meta?: AuditMeta,
  ) => void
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
  externalRows = null,
  onAudit,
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
  const [formFields, setFormFields] = useState<PrintFormField[]>(() =>
    loadPrintForm(),
  )
  const [scanFieldKey, setScanFieldKey] = useState<string | null>(null)
  const [operatorFields, setOperatorFields] = useState<Record<string, string>>(
    () => initialFormValues(loadPrintForm()),
  )
  const [editForm, setEditForm] = useState(false)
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
  const [centralNext, setCentralNext] = useState<number | null>(null)
  /** Draft for "currently at" so multi-digit typing isn't clobbered. */
  const [currentlyAtDraft, setCurrentlyAtDraft] = useState<string | null>(null)
  const [confirmCentralReset, setConfirmCentralReset] = useState(false)
  const opQty = operatorFields.qty ?? '1'
  const selectedPrinter = findPrinter(printerId)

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
      onStatus('Master URL is locked — only admin can change it')
      return relayCfg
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

  /** Ping the relay and refresh what it can offer this station. */
  async function testRelay(cfg: RelayConfig = relayCfg, announce = true) {
    if (!cfg.url) return
    setRelayState({
      kind: 'checking',
      detail: masterStatusLabel('checking', cfg),
    })
    try {
      const health = await checkRelayHealth(cfg)
      const detail = `${masterStatusLabel('linked', cfg)} · ${health.state.counters} counter(s), ${health.printers} printer(s)`
      setRelayState({ kind: 'ok', detail })
      const printers = await listRelayPrinters(cfg).catch(() => [] as RelayPrinter[])
      setRelayPrinters(printers)

      // Soft auto-select: prefer a ZT510 (or default) relay printer when unset.
      const preferred = preferRelayPrinter(printers)
      let nextCfg = cfg
      if (preferred && !cfg.printerId.trim()) {
        nextCfg = updateRelay({ printerId: preferred.id })
      }
      const active =
        printers.find((p) => p.id === nextCfg.printerId) ?? preferred
      if (active) {
        detectFromName(active.name, { soft: true, announce: false })
        // Adopt host/port from the named relay printer when still on defaults.
        if (!host.trim() || host.trim() === '10.6.0.22' || host.trim() === '192.168.1.50') {
          setHost(active.host)
        }
        if (active.port) setPort(active.port)
      }

      if (usesControlledSerials(controlled, nextCfg) && doc.serial) {
        const { refreshCloudPeek } = await import('../lib/serial')
        await refreshCloudPeek(doc).catch(() => null)
        setCentralNext(peekDocCentralNext(doc))
      }
      if (announce) onStatus(`Master ready — ${health.state.file}`)
    } catch (err) {
      const why = err instanceof Error ? err.message : 'Master unreachable'
      setRelayState({
        kind: 'down',
        detail: `${masterStatusLabel('offline', cfg)} — ${why}`,
      })
      if (announce) onStatus(why)
    }
  }

  function printLockBlocked(): string | null {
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

  function printReadiness(): { ok: boolean; detail: string } {
    const lockBlock = printLockBlocked()
    if (lockBlock) {
      return {
        ok: false,
        detail: `Blocked — template in use by ${lockBlock}. Only one computer at a time.`,
      }
    }
    // Controlled serials live in the cloud (Firestore) — Mac relay optional.
    if (doc.serial && usesControlledSerials(controlled, relayCfg)) {
      return {
        ok: true,
        detail:
          'Ready — Controlled serials from cloud master (never repeat, no Mac)',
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
    // network — browser needs the relay; desktop can open :9100 itself
    const viaRelay = isRelayPrintEnabled(relayCfg)
    if (!isTauri() && !viaRelay) {
      const tip = relayCfg.url
        ? 'Turn on “Print through the relay” under Central server below'
        : `Start central server (npm run relay) — it auto-connects at ${LOCAL_RELAY_URL}, or paste the URL under Central server below`
      return { ok: false, detail: tip }
    }
    if (!isTauri() && viaRelay && relayState.kind === 'down') {
      return {
        ok: false,
        detail: `Central server unreachable at ${relayCfg.url} — run npm run relay`,
      }
    }
    if (!host.trim() && !relayCfg.printerId) {
      return { ok: false, detail: 'Enter printer IP address' }
    }
    const target = relayCfg.printerId || `${host.trim()}:${port}`
    return {
      ok: true,
      detail: `Ready → ${target} (${printerLang.toUpperCase()})${viaRelay ? ' via central server' : ''}`,
    }
  }

  async function printEasy() {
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

  // On mount: use a saved URL, or auto-detect localhost then VITE_MASTER_URL.
  useEffect(() => {
    let cancelled = false
    async function bootRelay() {
      let cfg = loadRelayConfig()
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
      await testRelay(cfg, false)
    }
    void bootRelay()
    // Desktop: list OS printers and soft-select ZT510 when present.
    if (isTauri()) void refreshOsPrinters()
    // Already-saved OS queue (or default host label) — match catalog once.
    const savedOs = getOsPrinterName().trim()
    if (savedOs) detectFromName(savedOs, { soft: true, announce: false })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Controlled counter previews are informational only. Refresh while open;
  // never allocate from this cached value.
  useEffect(() => {
    if (!relayCfg.url || !doc.serial || !controlled) return
    const refresh = () => void testRelay(relayCfg, false)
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
    // testRelay is intentionally stable for this component lifecycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relayCfg.url, doc.serial?.field, controlled])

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
          const base = rows.map((row) =>
            applyOperator({ ...doc.sampleData, ...row }, operatorFields),
          )
          let jobs = expandByQty(base, opQty)
          if (doc.serial) {
            const allocated = await allocateJobSerials(doc, jobs, { controlled })
            jobs = allocated.rows
            onDocChange({
              serial: { ...doc.serial, start: allocated.nextAfter },
            })
          }
          const zpl = await batchToZpl(doc, jobs)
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
          return
        }
        if (payload.kind === 'json') {
          const parsed = JSON.parse(payload.contents) as
            | DataRow[]
            | { rows: DataRow[] }
          const rows = Array.isArray(parsed) ? parsed : parsed.rows
          if (!rows?.length) throw new Error('Watch JSON has no rows')
          const base = rows.map((row) =>
            applyOperator({ ...doc.sampleData, ...row }, operatorFields),
          )
          let jobs = expandByQty(base, opQty)
          if (doc.serial) {
            const allocated = await allocateJobSerials(doc, jobs, { controlled })
            jobs = allocated.rows
            onDocChange({
              serial: { ...doc.serial, start: allocated.nextAfter },
            })
          }
          const zpl = await batchToZpl(doc, jobs)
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
      `${success ? '' : 'FAILED · '}${doc.name} · ${method} · ${copies} label(s) · ${target}${note ? ` · ${note}` : ''}${rowMeta.rowsSummary ? ` · ${rowMeta.rowsSummary}` : ''}`,
      {
        labelName: doc.name,
        method,
        copies,
        host,
        port,
        printer: target,
        success,
        ...rowMeta,
      },
    )
    try {
      registerFromPrintRows(rows, { note: `print:${method}` })
    } catch {
      /* ledger optional */
    }
    if (sourceTemplateId) {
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
      void recordPrintEvent({
        templateId: sourceTemplateId,
        templateName: doc.name,
        station: relayCfg.station || stationName(),
        user: effectiveSession().name,
        copies,
        method,
        success,
        serials,
        note,
      }).catch(() => {
        /* shared ledger best-effort */
      })
    }
  }

  function auditPrintFailure(method: string, err: unknown, copies = 0) {
    const why = err instanceof Error ? err.message : String(err)
    const target = `${host}:${port}`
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
        rowsSummary: why.slice(0, 200),
      },
    )
  }

  /** Preview/count only — does not advance the durable counter. */
  function previewPrintRows(): DataRow[] {
    return expandByQty(mergedRows, opQty)
  }

  /**
   * Build job rows and permanently allocate serials (persist immediately).
   * Gaps are OK on failed sends; numbers are never reused.
   * Controlled templates: always re-fetch the live server doc first.
   */
  async function preparePrintJob(): Promise<DataRow[]> {
    await beginExclusivePrint()
    let printDoc = doc
    if (controlled && sourceTemplateId && isMasterBound(relayCfg)) {
      try {
        const live = await fetchRelayTemplate(sourceTemplateId, relayCfg)
        printDoc = live.doc
        // Keep the open canvas aligned with what we are about to print.
        onDocChange({
          name: printDoc.name,
          elements: printDoc.elements,
          size: printDoc.size,
          sampleData: printDoc.sampleData,
          serial: printDoc.serial,
          dpi: printDoc.dpi,
          unit: printDoc.unit,
          stockId: printDoc.stockId,
        })
      } catch (err) {
        const why = err instanceof Error ? err.message : 'Master unreachable'
        throw new Error(
          `Nothing printed — Controlled template must be pulled from the server. ${why}`,
        )
      }
    }

    const base =
      csvRows.length === 0
        ? [applyOperator({ ...printDoc.sampleData }, operatorFields)]
        : csvRows.map((row) =>
            applyOperator({ ...printDoc.sampleData, ...row }, operatorFields),
          )
    const expanded = expandByQty(base, opQty)
    if (!printDoc.serial) return expanded
    try {
      const { rows, nextAfter, source } = await allocateJobSerials(
        printDoc,
        expanded,
        { controlled },
      )
      if (source === 'cloud' || source === 'central') {
        setCentralNext(nextAfter)
        // Refresh preview cache after allocation; never influences next allocate.
        const { refreshCloudPeek } = await import('../lib/serial')
        await refreshCloudPeek(printDoc).catch(() => null)
        setCentralNext(peekDocCentralNext(printDoc) ?? nextAfter)
      } else {
        onDocChange({ serial: { ...printDoc.serial, start: nextAfter } })
      }
      return rows
    } catch (err) {
      // Controlled refuses to guess locally — see lib/serial.ts.
      const why = err instanceof Error ? err.message : 'Cloud serial master unreachable'
      if (usesControlledSerials(controlled, relayCfg)) {
        throw new Error(
          `Nothing printed — Controlled serial numbers unavailable. ${why}`,
        )
      }
      throw err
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
      const blob = await exportBatchPdf(doc, rows)
      downloadBlob(blob, `${slug(doc.name)}-batch.pdf`)
      logJob('pdf-batch', await batchToZpl(doc, rows), rows.length, rows)
      onStatus(`PDF batch: ${rows.length} labels`)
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
      const zpl = await batchToZpl(doc, rows)
      downloadText(zpl, `${slug(doc.name)}.zpl`)
      logJob('zpl-download', zpl, rows.length, rows)
      onStatus(`ZPL downloaded (${rows.length} labels)`)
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
      const tspl = batchToTspl(doc, rows)
      downloadText(tspl, `${slug(doc.name)}.tspl`)
      logJob('zpl-download', tspl, rows.length, rows, 'TSPL')
      onStatus(`TSPL downloaded (${rows.length} labels) — Godex/TSC`)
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
          ? await batchToTspl(doc, rows)
          : await batchToZpl(doc, rows)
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
          ? await batchToTspl(doc, rows)
          : await batchToZpl(doc, rows)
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
          ? await batchToTspl(doc, rows)
          : await batchToZpl(doc, rows)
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
        doc,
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
        const zpl = await batchToZpl(doc, rows)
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
      const zpl = await batchToZpl(doc, rows)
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
          `${entry.labelName} · reprint of ${entry.id} · ${entry.copies} label(s) · ${target}`,
          {
            labelName: entry.labelName,
            method: 'tcp',
            copies: entry.copies,
            host: entry.host || host,
            port: entry.port || port,
            printer: target,
            success: true,
            rowsSummary: `reprint of ${entry.id}`,
          },
        )
        if (sourceTemplateId) {
          void recordPrintEvent({
            templateId: sourceTemplateId,
            templateName: entry.labelName,
            station: relayCfg.station || stationName(),
            user: effectiveSession().name,
            copies: entry.copies,
            method: 'reprint',
            success: true,
            note: `reprint of ${entry.id}`,
          }).catch(() => null)
        }
        onStatus(`Reprinted ${entry.copies} label(s)`)
      } else {
        downloadText(entry.zpl, `reprint-${entry.id}.zpl`)
        onStatus('Desktop required for TCP reprint — downloaded ZPL instead')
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
  const centralSerials = usesControlledSerials(controlled, relayCfg)
  const canManageCentralSerials = can(effectiveSession(), 'manageUsers')
  const nextSerial = centralSerials ? centralNext : peekDocNextSerial(doc)
  const nextSerialFormatted =
    serial && nextSerial !== null
      ? formatSerialValue(serial, nextSerial)
      : null
  const ready = printReadiness()

  return (
    <div className="batch-embed">
      {sourceTemplateId ? (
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

      {pendingPrintRequest ? (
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
      <section className="print-control">
        <header className="print-control-head">
          <h2 className="print-control-title">Print</h2>
          <p className="print-control-summary">
            <span className="print-chip">{jobCount} label{jobCount === 1 ? '' : 's'}</span>
            <span className="print-chip">
              {csvRows.length ? 'CSV data' : 'Sample data'}
            </span>
            <span className="print-chip">{printerLang.toUpperCase()}</span>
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
            <label className="field-stack print-field">
              Printer IP
              <input
                className="input input-lg"
                value={host}
                placeholder="10.6.0.22"
                onChange={(e) => setHost(e.target.value)}
              />
            </label>
            <label className="field-stack print-field">
              Port
              <input
                className="input input-lg"
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value) || 9100)}
              />
            </label>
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
            Copies
            <input
              className="input input-lg"
              type="number"
              min={1}
              value={opQty}
              onChange={(e) =>
                setOperatorFields((prev) => ({
                  ...prev,
                  qty: e.target.value,
                }))
              }
            />
          </label>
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

        <p
          className={`print-ready${ready.ok ? ' is-ok' : ' is-blocked'}`}
          role="status"
        >
          {ready.detail}
        </p>

        <button
          type="button"
          className="btn btn-primary print-go-btn"
          disabled={busy || !ready.ok || Boolean(printLockBlocked())}
          onClick={() => void printEasy()}
        >
          {busy
            ? 'Printing…'
            : printLockBlocked()
              ? 'Print locked'
              : `Print ${jobCount} label${jobCount === 1 ? '' : 's'}`}
        </button>
      </section>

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
        {!relayCfg.url && builtInMasterUrl() ? (
          <div className="print-inline-actions">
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
            {relayPrinters.length > 0 && (
              <label className="field-stack">
                Shared printer
                <select
                  className="input"
                  value={relayCfg.printerId}
                  onChange={(e) => {
                    const id = e.target.value
                    updateRelay({ printerId: id })
                    const picked = relayPrinters.find((p) => p.id === id)
                    if (picked) {
                      detectFromName(picked.name, {
                        soft: false,
                        announce: true,
                      })
                      setHost(picked.host)
                      setPort(picked.port)
                    }
                  }}
                >
                  <option value="">— Use the IP above —</option>
                  {relayPrinters.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.host}:{p.port})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p className="print-control-summary">
              <span className="print-chip">
                {controlled
                  ? 'Controlled — always from server · exclusive edit · sequential never repeat'
                  : 'Master linked — Shared / open labels keep local serials'}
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
              Only <strong>Controlled / sequential</strong> templates block
              sequential print when the master is offline. Shared / open labels
              still print with local numbers.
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
            {centralSerials
              ? `Controlled server counter — ${relayCfg.url}`
              : controlled
                ? 'Controlled template — link Master server for never-repeat numbers'
                : 'Local counter (Shared / open) — works offline'}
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
              // Do not reset the durable counter — continue from last issued.
              const start = peekDocNextSerial({
                ...doc,
                serial: {
                  field: 'serial',
                  kind: 'numeric',
                  start: 1,
                  step: 1,
                  pad: 6,
                },
              })
              onDocChange({
                serial: {
                  field: 'serial',
                  kind: 'numeric',
                  start: start ?? 1,
                  step: 1,
                  pad: 6,
                },
              })
            }}
          />
          Auto-increment barcode / serial field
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
                Pad
                <input
                  className="input"
                  type="number"
                  value={serial.pad}
                  onChange={(e) =>
                    onDocChange({
                      serial: {
                        ...serial,
                        pad: Math.max(0, Number(e.target.value) || 0),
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
                // Central counters commit on blur via "Currently at" instead —
                // one request per keystroke would fight other stations.
                readOnly={centralSerials}
                onChange={(e) => {
                  const next = Math.max(0, Number(e.target.value) || 0)
                  const synced = setDocNextSerial(doc, next, { controlled })
                  onDocChange({ serial: synced ?? { ...serial, start: next } })
                }}
              />
              {centralSerials && (
                <span className="hint">
                  Controlled counter — read-only except for a confirmed admin reset.
                </span>
              )}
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

      <section className="data-section">
        <h2>Print form</h2>
        <p className="section-lead">
          Fill these before printing — values merge into every label row.
        </p>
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
        <button
          type="button"
          className="btn btn-subtle btn-sm"
          onClick={() => setEditForm((v) => !v)}
        >
          {editForm ? 'Done editing form' : 'Edit form fields…'}
        </button>
        {editForm && (
          <div className="form-builder">
            {formFields.map((f, i) => (
              <div key={f.id} className="form-builder-row">
                <input
                  className="input"
                  value={f.label}
                  onChange={(e) => {
                    const next = [...formFields]
                    next[i] = { ...f, label: e.target.value }
                    setFormFields(next)
                    savePrintForm(next)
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
                    setFormFields(next)
                    savePrintForm(next)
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
                    setFormFields(next)
                    savePrintForm(next)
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
                      setFormFields(next)
                      savePrintForm(next)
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
                      setFormFields(next)
                      savePrintForm(next)
                    }}
                  />
                )}
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() => {
                    const next = formFields.filter((x) => x.id !== f.id)
                    setFormFields(next)
                    savePrintForm(next)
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
                const next = [...formFields, newFormField()]
                setFormFields(next)
                savePrintForm(next)
                setOperatorFields((prev) => ({
                  ...prev,
                  ...initialFormValues([next[next.length - 1]!]),
                }))
              }}
            >
              + Add field
            </button>
          </div>
        )}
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
  const next = { ...row }
  for (const [key, value] of Object.entries(fields)) {
    if (value.trim()) next[key] = value.trim()
  }
  return next
}

/** Repeat each row `qty` times (operator copies). Min 1. */
function expandByQty(rows: DataRow[], qtyStr: string): DataRow[] {
  const n = Math.max(1, Math.min(500, Math.floor(Number(qtyStr) || 1)))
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
