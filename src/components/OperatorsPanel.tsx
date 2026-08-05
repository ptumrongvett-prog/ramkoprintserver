import { useEffect, useEffectEvent, useState, startTransition } from 'react'
import {
  createOperator,
  deactivateOperator,
  fetchOperators,
  updateOperator,
  type PrintOperator,
} from '../lib/operators'
import {
  isMasterBound,
  loadRelayConfig,
  type RelayConfig,
} from '../lib/relay'
import { can, type AccessSession } from '../lib/accessControl'

type Props = {
  session: AccessSession
  onStatus: (msg: string) => void
}

const POLL_MS = 30_000

function formatWhen(iso?: string | null) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString()
  } catch {
    return iso
  }
}

export function OperatorsPanel({ session, onStatus }: Props) {
  const allowed = can(session, 'parts')
  const [cfg, setCfg] = useState<RelayConfig>(() => loadRelayConfig())
  const [operators, setOperators] = useState<PrintOperator[]>([])
  const [updatedAt, setUpdatedAt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [draft, setDraft] = useState({ name: '', code: '' })
  const [resetCode, setResetCode] = useState<Record<string, string>>({})
  const bound = isMasterBound(cfg)

  const refresh = useEffectEvent(async (opts?: { silent?: boolean }) => {
    const nextCfg = loadRelayConfig()
    setCfg(nextCfg)
    if (!isMasterBound(nextCfg)) {
      setStale(true)
      setError(
        'Link a Master server URL (Data & Print) to open the print operators file.',
      )
      return
    }
    if (!opts?.silent) setBusy(true)
    try {
      const res = await fetchOperators(nextCfg)
      startTransition(() => {
        setOperators(res.operators)
        setUpdatedAt(res.updatedAt)
        setError(null)
        setStale(false)
      })
    } catch (err) {
      setStale(true)
      setError(err instanceof Error ? err.message : 'Operators refresh failed')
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
        Sign in as <strong>admin</strong> or <strong>designer</strong> to manage
        print operators.
      </p>
    )
  }

  async function addRow() {
    if (stale || !bound) {
      onStatus('Operators database offline — cannot add')
      return
    }
    if (!draft.name.trim()) {
      onStatus('Name is required')
      return
    }
    if (!draft.code.trim()) {
      onStatus('Print code is required (4–8 letters/numbers)')
      return
    }
    setBusy(true)
    try {
      const created = await createOperator(
        { name: draft.name.trim(), code: draft.code.trim() },
        cfg,
      )
      setOperators((prev) => [...prev, created])
      setDraft({ name: '', code: '' })
      onStatus(`Added operator ${created.name}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Add failed')
      onStatus('Could not add operator')
    } finally {
      setBusy(false)
    }
  }

  async function saveName(row: PrintOperator, name: string) {
    if (stale || !bound) {
      onStatus('Operators database offline — edits blocked')
      return
    }
    const trimmed = name.trim()
    if (!trimmed || trimmed === row.name) return
    setBusy(true)
    try {
      const updated = await updateOperator(row.id, { name: trimmed }, cfg)
      setOperators((prev) => prev.map((o) => (o.id === row.id ? updated : o)))
      onStatus(`Updated ${updated.name}`)
    } catch (err) {
      setStale(true)
      setError(err instanceof Error ? err.message : 'Update failed')
      onStatus('Operator update failed')
      await refresh({ silent: true })
    } finally {
      setBusy(false)
    }
  }

  async function applyCode(row: PrintOperator) {
    const code = (resetCode[row.id] || '').trim()
    if (!code) {
      onStatus('Enter a new 4–8 character code')
      return
    }
    if (stale || !bound) {
      onStatus('Operators database offline — cannot reset code')
      return
    }
    setBusy(true)
    try {
      const updated = await updateOperator(row.id, { code }, cfg)
      setOperators((prev) => prev.map((o) => (o.id === row.id ? updated : o)))
      setResetCode((m) => {
        const next = { ...m }
        delete next[row.id]
        return next
      })
      onStatus(`Code reset for ${updated.name}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code reset failed')
      onStatus('Could not reset code')
    } finally {
      setBusy(false)
    }
  }

  async function toggleActive(row: PrintOperator) {
    if (stale || !bound) {
      onStatus('Operators database offline — cannot change status')
      return
    }
    setBusy(true)
    try {
      const updated = row.active
        ? await deactivateOperator(row.id, cfg)
        : await updateOperator(row.id, { active: true }, cfg)
      setOperators((prev) => prev.map((o) => (o.id === row.id ? updated : o)))
      onStatus(
        updated.active
          ? `Enabled ${updated.name}`
          : `Disabled ${updated.name}`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status change failed')
      onStatus('Could not change operator status')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="parts-master">
      <p className="section-lead">
        Central print codes on the relay (
        <code>server/data/operators.json</code>). Operators enter a short code
        before Print; the name is written to the print log / PrintTrace. Codes
        are hashed — never stored in Sheets or this browser.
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
        <span className="parts-master-count" role="status">
          {operators.filter((o) => o.active).length} active / {operators.length}{' '}
          total
          {updatedAt
            ? ` · updated ${new Date(updatedAt).toLocaleString()}`
            : ''}
          {busy ? ' · syncing…' : ''}
        </span>
      </div>

      {(error || stale) && (
        <p className={`govern-note${stale ? ' is-blocked' : ''}`} role="alert">
          {stale
            ? 'Offline / stale — edits blocked until the master answers. '
            : ''}
          {error}
        </p>
      )}

      <div className="parts-master-table-wrap">
        <table className="parts-master-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Active</th>
              <th scope="col">Last used</th>
              <th scope="col">Set / reset code</th>
              <th scope="col" className="parts-master-col-actions">
                {' '}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="parts-master-add-row">
              <td>
                <input
                  value={draft.name}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, name: e.target.value }))
                  }
                  placeholder="Display name"
                  disabled={busy || stale || !bound}
                />
              </td>
              <td className="hint">new</td>
              <td className="hint">—</td>
              <td>
                <input
                  value={draft.code}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, code: e.target.value }))
                  }
                  placeholder="4–8 code"
                  autoComplete="off"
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
            {operators.map((row) => (
              <tr key={row.id} className={row.active ? undefined : 'is-muted'}>
                <td>
                  <input
                    defaultValue={row.name}
                    key={`${row.id}-name-${row.updatedAt ?? ''}`}
                    disabled={busy || stale}
                    onBlur={(e) => void saveName(row, e.target.value)}
                    aria-label={`Operator name ${row.name}`}
                  />
                </td>
                <td>{row.active ? 'Yes' : 'No'}</td>
                <td className="hint">{formatWhen(row.lastUsedAt)}</td>
                <td>
                  <input
                    type="password"
                    value={resetCode[row.id] ?? ''}
                    onChange={(e) =>
                      setResetCode((m) => ({
                        ...m,
                        [row.id]: e.target.value,
                      }))
                    }
                    placeholder="New code"
                    autoComplete="new-password"
                    disabled={busy || stale || !bound}
                    aria-label={`New code for ${row.name}`}
                  />
                </td>
                <td className="parts-master-row-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={
                      busy || stale || !bound || !(resetCode[row.id] || '').trim()
                    }
                    onClick={() => void applyCode(row)}
                  >
                    Set code
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    disabled={busy || stale || !bound}
                    onClick={() => void toggleActive(row)}
                  >
                    {row.active ? 'Disable' : 'Enable'}
                  </button>
                </td>
              </tr>
            ))}
            {!operators.length && !busy && (
              <tr>
                <td colSpan={5} className="hint">
                  {bound
                    ? 'No operators yet — add a name and code.'
                    : 'Connect to the master relay to load operators.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
