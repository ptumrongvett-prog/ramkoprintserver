import { useEffect, useEffectEvent, useRef, useState, startTransition } from 'react'
import {
  createMasterPart,
  deleteMasterPart,
  exportMasterPartsCsv,
  fetchMasterParts,
  importMasterParts,
  updateMasterPart,
  type MasterPart,
} from '../lib/partsMaster'
import {
  isMasterBound,
  loadRelayConfig,
  type RelayConfig,
} from '../lib/relay'
import { downloadText } from '../lib/exportLabel'
import { can, type AccessSession } from '../lib/accessControl'

type Props = {
  session: AccessSession
  onStatus: (msg: string) => void
  /** Click / Use on label — fill Part # + DESC on the open design. */
  onUsePart?: (part: MasterPart) => void
}

const POLL_MS = 30_000

export function PartsMasterPanel({ session, onStatus, onUsePart }: Props) {
  const allowed = can(session, 'parts')
  const [cfg, setCfg] = useState<RelayConfig>(() => loadRelayConfig())
  const [parts, setParts] = useState<MasterPart[]>([])
  const [updatedAt, setUpdatedAt] = useState('')
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [draft, setDraft] = useState({ part: '', description: '', customer: '' })
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const bound = isMasterBound(cfg)

  const refresh = useEffectEvent(async (opts?: { silent?: boolean }) => {
    const nextCfg = loadRelayConfig()
    setCfg(nextCfg)
    if (!isMasterBound(nextCfg)) {
      setStale(true)
      setError('Link a Master server URL (Data & Print) to open the live parts file.')
      return
    }
    if (!opts?.silent) setBusy(true)
    try {
      const res = await fetchMasterParts(nextCfg)
      startTransition(() => {
        setParts(res.parts)
        setUpdatedAt(res.updatedAt)
        setError(null)
        setStale(false)
      })
    } catch (err) {
      setStale(true)
      setError(err instanceof Error ? err.message : 'Parts refresh failed')
    } finally {
      if (!opts?.silent) setBusy(false)
    }
  })

  useEffect(() => {
    if (!allowed) return
    void refresh()
    const id = window.setInterval(() => void refresh({ silent: true }), POLL_MS)
    const onFocus = () => void refresh({ silent: true })
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('focus', onFocus)
    }
  }, [allowed])

  if (!allowed) {
    return (
      <p className="govern-note">
        Sign in as <strong>admin</strong> or <strong>designer</strong> to open the
        master parts database.
      </p>
    )
  }

  const q = filter.trim().toLowerCase()
  const visible = q
    ? parts.filter(
        (p) =>
          p.part.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.customer.toLowerCase().includes(q),
      )
    : parts

  async function saveCell(
    row: MasterPart,
    field: 'part' | 'description' | 'customer',
    value: string,
  ) {
    if (stale || !bound) {
      onStatus('Parts database offline — edits blocked')
      return
    }
    const trimmed = value.trim()
    if (trimmed === row[field]) return
    setBusy(true)
    try {
      const updated = await updateMasterPart(row.id, { [field]: trimmed }, cfg)
      setParts((prev) => prev.map((p) => (p.id === row.id ? updated : p)))
      onStatus(`Updated ${updated.part || 'part'}`)
    } catch (err) {
      setStale(true)
      setError(err instanceof Error ? err.message : 'Update failed')
      onStatus('Part update failed — refreshed from server')
      await refresh({ silent: true })
    } finally {
      setBusy(false)
    }
  }

  async function addRow() {
    if (stale || !bound) {
      onStatus('Parts database offline — cannot add')
      return
    }
    if (!draft.part.trim()) {
      onStatus('Part # is required')
      return
    }
    setBusy(true)
    try {
      const created = await createMasterPart(
        {
          part: draft.part.trim(),
          description: draft.description.trim(),
          customer: draft.customer.trim(),
        },
        cfg,
      )
      setParts((prev) => [...prev, created])
      setDraft({ part: '', description: '', customer: '' })
      onStatus(`Added ${created.part}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Add failed')
      onStatus('Could not add part')
    } finally {
      setBusy(false)
    }
  }

  async function removeRow(row: MasterPart) {
    if (stale || !bound) {
      onStatus('Parts database offline — cannot delete')
      return
    }
    if (!window.confirm(`Delete part ${row.part || row.id}?`)) return
    setBusy(true)
    try {
      await deleteMasterPart(row.id, cfg)
      setParts((prev) => prev.filter((p) => p.id !== row.id))
      onStatus(`Deleted ${row.part || 'part'}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed')
      onStatus('Could not delete part')
    } finally {
      setBusy(false)
    }
  }

  async function onExport() {
    if (!bound) return
    setBusy(true)
    try {
      const csv = await exportMasterPartsCsv(cfg)
      downloadText(csv, 'parts-master.csv')
      onStatus(`Exported ${parts.length} part(s)`)
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  async function runImport(text: string, replace: boolean) {
    if (stale || !bound) {
      onStatus('Parts database offline — import blocked')
      return
    }
    setBusy(true)
    try {
      const res = await importMasterParts({ text, replace }, cfg)
      await refresh({ silent: true })
      onStatus(
        replace
          ? `Replaced master parts — ${res.count} row(s)`
          : `Imported ${res.added} new · skipped ${res.skipped} duplicate(s) · ${res.count} total`,
      )
      setPasteOpen(false)
      setPasteText('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed')
      onStatus('Import failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="parts-master">
      <p className="section-lead">
        Live master catalog on the private relay (
        <code>server/data/parts-master.json</code>). Not bundled in the web app.
        Requires app sign-in and the master relay token when configured.
      </p>

      <div className="govern-actions parts-master-toolbar">
        <button
          type="button"
          className="btn btn-outline"
          disabled={busy || !bound}
          onClick={() => void refresh()}
        >
          Refresh
        </button>
        <button
          type="button"
          className="btn btn-outline"
          disabled={busy || !bound || stale}
          onClick={() => void onExport()}
        >
          Export CSV
        </button>
        <button
          type="button"
          className="btn btn-outline"
          disabled={busy || !bound || stale}
          onClick={() => fileRef.current?.click()}
        >
          Import CSV
        </button>
        <button
          type="button"
          className="btn btn-subtle"
          disabled={busy || !bound || stale}
          onClick={() => setPasteOpen((v) => !v)}
        >
          Paste import
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.tsv,text/csv,text/tab-separated-values,text/plain"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            void file.text().then((text) => runImport(text, false))
          }}
        />
        <label className="parts-master-filter">
          Filter
          <input
            type="search"
            placeholder="Part / description / customer"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <span className="parts-master-count" role="status">
          {visible.length === parts.length
            ? `${parts.length} part(s)`
            : `${visible.length} of ${parts.length} part(s)`}
          {updatedAt
            ? ` · updated ${new Date(updatedAt).toLocaleString()}`
            : ''}
          {busy ? ' · syncing…' : ''}
        </span>
      </div>

      {(error || stale) && (
        <p className={`govern-note${stale ? ' is-blocked' : ''}`} role="alert">
          {stale ? 'Offline / stale — edits blocked until the master answers. ' : ''}
          {error}
        </p>
      )}

      {pasteOpen && (
        <div className="parts-master-paste">
          <textarea
            rows={8}
            placeholder="Paste Part# / DESC# / CUSTOMER (tab or comma separated)…"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            disabled={busy || stale}
          />
          <div className="govern-actions">
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy || stale || !pasteText.trim()}
              onClick={() => void runImport(pasteText, false)}
            >
              Merge paste
            </button>
            <button
              type="button"
              className="btn btn-subtle"
              disabled={busy || stale || !pasteText.trim()}
              onClick={() => {
                if (
                  window.confirm(
                    'Replace the entire master parts file with this paste?',
                  )
                ) {
                  void runImport(pasteText, true)
                }
              }}
            >
              Replace all
            </button>
          </div>
        </div>
      )}

      <div className="parts-master-table-wrap">
        <table className="parts-master-table">
          <thead>
            <tr>
              <th scope="col">Part #</th>
              <th scope="col">Description</th>
              <th scope="col">Customer</th>
              <th scope="col" className="parts-master-col-actions">
                {' '}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="parts-master-add-row">
              <td>
                <input
                  value={draft.part}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, part: e.target.value }))
                  }
                  placeholder="Part #"
                  disabled={busy || stale || !bound}
                />
              </td>
              <td>
                <input
                  value={draft.description}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, description: e.target.value }))
                  }
                  placeholder="Description"
                  disabled={busy || stale || !bound}
                />
              </td>
              <td>
                <input
                  value={draft.customer}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, customer: e.target.value }))
                  }
                  placeholder="Customer"
                  disabled={busy || stale || !bound}
                />
              </td>
              <td>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={busy || stale || !bound}
                  onClick={() => void addRow()}
                >
                  Add
                </button>
              </td>
            </tr>
            {visible.map((row) => (
              <tr key={row.id}>
                <td>
                  <input
                    defaultValue={row.part}
                    key={`${row.id}-part-${row.updatedAt ?? ''}`}
                    disabled={busy || stale}
                    onBlur={(e) => void saveCell(row, 'part', e.target.value)}
                    aria-label={`Part number ${row.part}`}
                  />
                </td>
                <td>
                  <input
                    defaultValue={row.description}
                    key={`${row.id}-desc-${row.updatedAt ?? ''}`}
                    disabled={busy || stale}
                    onBlur={(e) =>
                      void saveCell(row, 'description', e.target.value)
                    }
                    aria-label={`Description for ${row.part}`}
                  />
                </td>
                <td>
                  <input
                    defaultValue={row.customer}
                    key={`${row.id}-cust-${row.updatedAt ?? ''}`}
                    disabled={busy || stale}
                    onBlur={(e) =>
                      void saveCell(row, 'customer', e.target.value)
                    }
                    aria-label={`Customer for ${row.part}`}
                  />
                </td>
                <td className="parts-master-row-actions">
                  {onUsePart && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        onUsePart(row)
                        onStatus(`Part ${row.part} → label`)
                      }}
                      title="Put Part # and DESC on the open label"
                    >
                      Use
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    disabled={busy || stale}
                    onClick={() => void removeRow(row)}
                    aria-label={`Delete ${row.part}`}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {!visible.length && !busy && (
              <tr>
                <td colSpan={4} className="hint">
                  {parts.length
                    ? 'No rows match this filter.'
                    : bound
                      ? 'No parts yet — import CSV/paste or add a row.'
                      : 'Connect to the master relay to load parts.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
