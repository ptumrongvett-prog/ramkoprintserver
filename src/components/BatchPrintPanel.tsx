import { useEffect, useMemo, useRef, useState } from 'react'
import type { DataRow, LabelDocument } from '../types/label'
import { parseCsv } from '../lib/csv'
import { parseSpreadsheet } from '../lib/excel'
import { buildRowData } from '../lib/serial'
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
  sendRawViaBridge,
  sendZplBrowserPrint,
} from '../lib/print'
import { dispatchPrint } from '../lib/printDispatch'
import {
  getOsPrinterName,
  getPrinterConnection,
  getPrinterLanguage,
  getSerialBaud,
  LANGUAGE_HINTS,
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
  emitterLanguage,
  findPrinter,
  getSelectedPrinterId,
  popularPrinters,
  setSelectedPrinterId,
} from '../lib/thermalPrinters'
import { registerFromPrintRows } from '../lib/trackTrace'
import { isWebSerialSupported, printRawViaSerial } from '../lib/printSerial'
import {
  appendPrintLog,
  clearPrintLog,
  loadPrintLog,
  type PrintLogEntry,
} from '../lib/printLog'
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
  onPreviewRow: (row: DataRow | null, index: number) => void
  onStatus: (msg: string) => void
  onDocChange: (patch: Partial<LabelDocument>) => void
  onInsertField: (field: string) => void
  onApplyBarcodeValue: (value: string) => void
  /** Rows pushed from ERP connector (Govern tab). */
  externalRows?: DataRow[] | null
  /** Who/what/when for Govern audit trail */
  onAudit?: (action: 'print' | 'reprint', detail: string) => void
}

export function BatchPrintPanel({
  doc,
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
    getPrinterConnection(),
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
  const [operatorFields, setOperatorFields] = useState<Record<string, string>>(
    () => initialFormValues(loadPrintForm()),
  )
  const [editForm, setEditForm] = useState(false)
  const [printerId, setPrinterId] = useState(() => getSelectedPrinterId())
  const [osPrinters, setOsPrinters] = useState<string[]>([])
  const [osPrinterName, setOsPrinterNameState] = useState(() =>
    getOsPrinterName(),
  )
  /** Simple print UI mode (maps onto connection + action). */
  type EasyPrintMode = 'network' | 'driver' | 'browser' | 'pdf'
  const [easyMode, setEasyMode] = useState<EasyPrintMode>(() => {
    const c = getPrinterConnection()
    if (c === 'os-driver') return 'driver'
    if (c === 'browser-print') return 'browser'
    return 'network'
  })
  const [showDriverSetup, setShowDriverSetup] = useState(false)
  const [showAdvancedPrint, setShowAdvancedPrint] = useState(false)
  const opQty = operatorFields.qty ?? '1'
  const selectedPrinter = findPrinter(printerId)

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

  function printReadiness(): { ok: boolean; detail: string } {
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
          detail: 'Need desktop app (npm run tauri:dev) for OS / Zebra drivers',
        }
      }
      if (!osPrinterName.trim()) {
        return {
          ok: false,
          detail: 'Pick an installed printer below (Refresh list)',
        }
      }
      return {
        ok: true,
        detail: `Ready → ${osPrinterName}`,
      }
    }
    // network
    if (!host.trim()) {
      return { ok: false, detail: 'Enter printer IP address' }
    }
    const via = isTauri() ? '' : ' via local bridge'
    return {
      ok: true,
      detail: `Ready → ${host.trim()}:${port} (${printerLang.toUpperCase()})${via}`,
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
          const merged = rows.map((row, i) =>
            applyOperator(buildRowData(doc, row, i), operatorFields),
          )
          const jobs = expandByQty(merged, opQty)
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
          const merged = rows.map((row, i) =>
            applyOperator(buildRowData(doc, row, i), operatorFields),
          )
          const jobs = expandByQty(merged, opQty)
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
  }, [doc, host, port, onStatus, operatorFields, opQty])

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
      if (!osPrinterName && list.length) {
        const zebra =
          list.find((n) => /zebra/i.test(n)) ??
          list.find((n) => /zdesigner|zd\d|zt\d|gk\d|gc\d/i.test(n))
        if (zebra) {
          setOsPrinterNameState(zebra)
          setOsPrinterName(zebra)
        }
      }
      onStatus(
        list.length
          ? `Found ${list.length} OS printer(s)`
          : 'No OS printers found — install Zebra Setup Utilities',
      )
    } catch (e) {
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
    note?: string,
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
    onAudit?.(
      'print',
      `${doc.name} · ${method} · ${copies} label(s)${note ? ` · ${note}` : ''}`,
    )
    try {
      registerFromPrintRows(printRows(), { note: `print:${method}` })
    } catch {
      /* ledger optional */
    }
  }

  function printRows(): DataRow[] {
    return expandByQty(mergedRows, opQty)
  }

  async function exportPdfBatch() {
    try {
      setBusy(true)
      const rows = printRows()
      onStatus(`Exporting ${rows.length} PDF labels…`)
      const blob = await exportBatchPdf(doc, rows)
      downloadBlob(blob, `${slug(doc.name)}-batch.pdf`)
      logJob('pdf-batch', await batchToZpl(doc, rows), rows.length)
      onStatus(`PDF batch: ${rows.length} labels`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Batch PDF failed')
    } finally {
      setBusy(false)
    }
  }

  async function downloadZpl() {
    try {
      setBusy(true)
      const rows = printRows()
      const zpl = await batchToZpl(doc, rows)
      downloadText(zpl, `${slug(doc.name)}.zpl`)
      logJob('zpl-download', zpl, rows.length)
      onStatus(`ZPL downloaded (${rows.length} labels)`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'ZPL export failed')
    } finally {
      setBusy(false)
    }
  }

  async function downloadTspl() {
    try {
      setBusy(true)
      const rows = printRows()
      const tspl = batchToTspl(doc, rows)
      downloadText(tspl, `${slug(doc.name)}.tspl`)
      logJob('zpl-download', tspl, rows.length, 'TSPL')
      onStatus(`TSPL downloaded (${rows.length} labels) — Godex/TSC`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'TSPL export failed')
    } finally {
      setBusy(false)
    }
  }

  async function printTcp() {
    try {
      setBusy(true)
      const rows = printRows()
      const lang = printerLang
      const payload =
        lang === 'tspl'
          ? await batchToTspl(doc, rows)
          : await batchToZpl(doc, rows)
      // Browsers have no raw sockets, so fall back to the local Node bridge.
      let detail = `${host.trim()}:${port}`
      if (isTauri()) {
        await sendRawTcp(host.trim(), port, payload)
      } else {
        detail = await sendRawViaBridge(host.trim(), port, payload)
      }
      logJob('tcp', payload, rows.length, `${lang.toUpperCase()} → ${detail}`)
      onStatus(`Sent ${rows.length} label(s) to ${detail} (${lang.toUpperCase()})`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'TCP print failed')
    } finally {
      setBusy(false)
    }
  }

  async function printUsbSerial() {
    try {
      setBusy(true)
      const rows = printRows()
      const lang = printerLang
      const payload =
        lang === 'tspl'
          ? await batchToTspl(doc, rows)
          : await batchToZpl(doc, rows)
      const detail = await printRawViaSerial(payload, serialBaud)
      logJob('tcp', payload, rows.length, detail)
      onStatus(`Sent ${rows.length} label(s) — ${detail}`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'USB serial print failed')
    } finally {
      setBusy(false)
    }
  }

  async function printViaOsDriver() {
    try {
      setBusy(true)
      if (!osPrinterName.trim()) {
        onStatus('Select an OS / Zebra printer first (Refresh list)')
        return
      }
      const rows = printRows()
      const payload =
        printerLang === 'tspl'
          ? await batchToTspl(doc, rows)
          : await batchToZpl(doc, rows)
      await sendRawNamedPrinter(osPrinterName.trim(), payload)
      logJob('tcp', payload, rows.length, `os-driver:${osPrinterName}`)
      onStatus(
        `Sent ${rows.length} label(s) via OS driver → ${osPrinterName}`,
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'OS driver print failed')
    } finally {
      setBusy(false)
    }
  }

  async function printViaBridge() {
    try {
      setBusy(true)
      const rows = printRows()
      const payload =
        printerLang === 'tspl'
          ? await batchToTspl(doc, rows)
          : await batchToZpl(doc, rows)
      const detail = await sendRawViaBridge(host.trim(), port, payload)
      logJob('tcp', payload, rows.length, `bridge:${detail}`)
      onStatus(`Sent ${rows.length} label(s) to ${detail} via local bridge`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Print bridge failed')
    } finally {
      setBusy(false)
    }
  }

  async function printSmart() {
    try {
      setBusy(true)
      const rows = printRows()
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
        result.detail,
      )
      onStatus(
        `Printed ${rows.length} label(s) via ${result.method} (${result.detail})`,
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Print failed')
    } finally {
      setBusy(false)
    }
  }

  async function proveZpl(send: boolean) {
    try {
      setBusy(true)
      if (!isTauri()) {
        const rows = printRows()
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
        logJob('tcp', result.zpl_preview, 1, 'prove-out')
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
      const rows = printRows()
      const zpl = await batchToZpl(doc, rows)
      const name = await sendZplBrowserPrint(zpl)
      logJob('browser-print', zpl, rows.length, name)
      onStatus(`Sent ${rows.length} labels via Browser Print → ${name}`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Browser Print failed')
    } finally {
      setBusy(false)
    }
  }

  async function reprint(entry: PrintLogEntry) {
    try {
      setBusy(true)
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
        onAudit?.(
          'reprint',
          `${entry.labelName} · reprint of ${entry.id} · ${entry.copies} label(s)`,
        )
        onStatus(`Reprinted ${entry.copies} label(s)`)
      } else {
        downloadText(entry.zpl, `reprint-${entry.id}.zpl`)
        onStatus('Desktop required for TCP reprint — downloaded ZPL instead')
      }
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Reprint failed')
    } finally {
      setBusy(false)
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
  const jobCount = printRows().length
  const ready = printReadiness()

  return (
    <div className="batch-embed">
      <section className="print-control">
        <header className="print-control-head">
          <h2 className="print-control-title">Print</h2>
          <p className="print-control-summary">
            <span className="print-chip">{jobCount} label{jobCount === 1 ? '' : 's'}</span>
            <span className="print-chip">
              {csvRows.length ? 'CSV data' : 'Sample data'}
            </span>
            <span className="print-chip">{printerLang.toUpperCase()}</span>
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
            <label className="field-stack print-field">
              Installed printer
              <select
                className="input input-lg"
                value={osPrinterName}
                onChange={(e) => {
                  setOsPrinterNameState(e.target.value)
                  setOsPrinterName(e.target.value)
                }}
              >
                <option value="">— Select printer —</option>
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
                Refresh list
              </button>
              <button
                type="button"
                className="btn btn-subtle"
                onClick={() => setShowDriverSetup((v) => !v)}
              >
                {showDriverSetup ? 'Hide setup' : 'Install driver…'}
              </button>
            </div>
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
          disabled={busy || !ready.ok}
          onClick={() => void printEasy()}
        >
          {busy ? 'Printing…' : `Print ${jobCount} label${jobCount === 1 ? '' : 's'}`}
        </button>

        {/* Escape hatch: the main button already uses the bridge in network mode. */}
        {!isTauri() && host.trim() && (!ready.ok || easyMode !== 'network') && (
          <button
            type="button"
            className="btn print-go-btn"
            disabled={busy}
            onClick={() => void printViaBridge()}
            title={`Send raw ZPL/TSPL straight to ${host}:${port} through the local print bridge`}
          >
            {busy ? 'Printing…' : `Print to ${host}:${port} (local bridge)`}
          </button>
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
            </label>
          )
        })}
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
        <h2>Serialization</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={Boolean(serial)}
            onChange={(e) =>
              onDocChange({
                serial: e.target.checked
                  ? {
                      field: 'serial',
                      kind: 'numeric',
                      start: 1,
                      step: 1,
                      pad: 6,
                    }
                  : undefined,
              })
            }
          />
          Auto-increment {'{{serial}}'}
        </label>
        {serial && (
          <div className="row2">
            <label className="field-stack">
              Start
              <input
                className="input"
                type="number"
                value={serial.start}
                onChange={(e) =>
                  onDocChange({
                    serial: { ...serial, start: Number(e.target.value) || 0 },
                  })
                }
              />
            </label>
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
              const id = e.target.value
              setPrinterId(id)
              setSelectedPrinterId(id)
              const p = findPrinter(id)
              if (!p) return
              const lang = emitterLanguage(p.language)
              setPrinterLangState(lang)
              setPrinterLanguage(lang)
              setPort(p.port)
              onDocChange({ dpi: p.dpi })
              onStatus(
                `${p.brand} ${p.model} → ${lang.toUpperCase()} @ ${p.dpi} DPI — ${p.notes}`,
              )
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
                setPrinterId(p.id)
                setSelectedPrinterId(p.id)
                const lang = emitterLanguage(p.language)
                setPrinterLangState(lang)
                setPrinterLanguage(lang)
                setPort(p.port)
                onDocChange({ dpi: p.dpi })
                setEasyPrintMode('driver')
              }}
              osPrinters={osPrinters}
              osPrinterName={osPrinterName}
              onOsPrinterName={(name) => {
                setOsPrinterNameState(name)
                setOsPrinterName(name)
                if (name) setEasyPrintMode('driver')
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
