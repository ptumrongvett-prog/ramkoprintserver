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
import { isTauri, sendZplBrowserPrint, sendZplTcp } from '../lib/print'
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

type Props = {
  doc: LabelDocument
  onPreviewRow: (row: DataRow | null, index: number) => void
  onStatus: (msg: string) => void
  onDocChange: (patch: Partial<LabelDocument>) => void
  onInsertField: (field: string) => void
  onApplyBarcodeValue: (value: string) => void
}

export function BatchPrintPanel({
  doc,
  onPreviewRow,
  onStatus,
  onDocChange,
  onInsertField,
  onApplyBarcodeValue,
}: Props) {
  const [headers, setHeaders] = useState<string[]>([])
  const [csvRows, setCsvRows] = useState<DataRow[]>([])
  const [previewIndex, setPreviewIndex] = useState(0)
  const [host, setHost] = useState(
    () => localStorage.getItem('ramko-printer-host') || '192.168.1.50',
  )
  const [port, setPort] = useState(
    () => Number(localStorage.getItem('ramko-printer-port')) || 9100,
  )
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
  const [operatorFields, setOperatorFields] = useState<Record<string, string>>(
    () => ({ lot: '', qty: '1' }),
  )
  const [newOpKey, setNewOpKey] = useState('')

  const opQty = operatorFields.qty ?? '1'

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
        if (payload.kind === 'zpl') {
          await sendZplTcp(host, port, payload.contents)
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
          onStatus(`Watch: printed ZPL ${afterOk}`)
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
          await sendZplTcp(host, port, zpl)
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
          await sendZplTcp(host, port, zpl)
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
      const zpl = await batchToZpl(doc, rows)
      await validateZplCmd(zpl)
      await sendZplTcp(host.trim(), port, zpl)
      logJob('tcp', zpl, rows.length)
      onStatus(`Sent ${rows.length} labels to ${host}:${port}`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'TCP print failed')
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
        await sendZplTcp(entry.host || host, entry.port || port, entry.zpl)
        logJob('tcp', entry.zpl, entry.copies, `reprint of ${entry.id}`)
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

  return (
    <div className="batch-embed">
      <section>
        <h2>Batch / CSV / Excel</h2>
        <p className="hint">Load data → preview → PDF batch or ZPL print.</p>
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
        <h2>Operator form</h2>
        <p className="hint">
          Print-time prompts merged into every row (like BarTender data entry).
          Qty controls copies.
        </p>
        {Object.entries(operatorFields).map(([key, value]) => (
          <label className="field-stack" key={key}>
            {key === 'qty' ? 'Qty (copies)' : key}
            <input
              className="input"
              type={key === 'qty' ? 'number' : 'text'}
              min={key === 'qty' ? 1 : undefined}
              value={value}
              placeholder={key === 'lot' ? 'LOT-42' : key}
              onChange={(e) =>
                setOperatorFields((prev) => ({
                  ...prev,
                  [key]: e.target.value,
                }))
              }
            />
          </label>
        ))}
        <div className="row2">
          <label className="field-stack">
            Add prompt
            <input
              className="input"
              value={newOpKey}
              placeholder="operator_id"
              onChange={(e) => setNewOpKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  const key = newOpKey.trim().replace(/\s+/g, '_')
                  if (!key || key in operatorFields) {
                    setNewOpKey('')
                    return
                  }
                  setOperatorFields((prev) => ({ ...prev, [key]: '' }))
                  setNewOpKey('')
                }
              }}
            />
          </label>
          <div className="field-stack">
            <span>&nbsp;</span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                const key = newOpKey.trim().replace(/\s+/g, '_')
                if (!key || key in operatorFields) {
                  setNewOpKey('')
                  return
                }
                setOperatorFields((prev) => ({ ...prev, [key]: '' }))
                setNewOpKey('')
              }}
            >
              Add
            </button>
          </div>
        </div>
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
        <h2>Export / Print</h2>
        <div className="stack-btns">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={exportPdfBatch}
          >
            Export PDF batch ({jobCount})
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy}
            onClick={downloadZpl}
          >
            Download ZPL batch
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy}
            onClick={downloadTspl}
          >
            Download TSPL batch
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy}
            onClick={printBrowserPrint}
          >
            Zebra Browser Print
          </button>
        </div>
      </section>

      <section>
        <h2>TCP :9100</h2>
        <div className="row2">
          <label className="field-stack">
            Printer IP
            <input
              className="input"
              value={host}
              onChange={(e) => setHost(e.target.value)}
            />
          </label>
          <label className="field-stack">
            Port
            <input
              className="input"
              type="number"
              value={port}
              onChange={(e) => setPort(Number(e.target.value) || 9100)}
            />
          </label>
        </div>
        <div className="stack-btns">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !isTauri()}
            onClick={printTcp}
          >
            Send ZPL over TCP
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy}
            onClick={() => proveZpl(false)}
          >
            Validate prove-out ZPL
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || !isTauri()}
            onClick={() => proveZpl(true)}
          >
            Prove: send test label
          </button>
        </div>
        {!isTauri() && (
          <p className="hint">
            TCP / watch / API need <code>npm run tauri:dev</code>
          </p>
        )}
        <p className="hint">
          Prove sends a known-good Ramko Track label to {host}:{port} (4×2″ @
          203 DPI).
        </p>
      </section>

      <section>
        <h2>Watch folder</h2>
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
          Keep files in place (don’t move to processed/failed)
        </label>
        <p className="hint">
          Drop .csv / .json / .zpl → TCP print.
          {keepInPlace ? (
            <> Files stay in the watch folder.</>
          ) : (
            <>
              {' '}
              Moves to <code>processed/</code> only on success; failures go to{' '}
              <code>failed/</code>.
            </>
          )}
        </p>
      </section>

      <Gs1Helper
        sampleData={doc.sampleData}
        onApplyToBarcode={onApplyBarcodeValue}
        onStatus={onStatus}
      />

      <section>
        <h2>REST print API</h2>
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
          Headless POST http://127.0.0.1:{apiPort}/v1/print
          <br />
          Raw: {`{"zpl":"^XA...^XZ"}`}
          <br />
          Rows: {`{"rows":[{"sku":"A"}],"template":{…}}`} — merged + printed in
          Rust (UI not required).
          <br />
          Or register current template, then {`{"rows":[…]}`} only.
        </p>
      </section>

      <section>
        <h2>Print log / reprint</h2>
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
