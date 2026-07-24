import { useEffect, useMemo, useState } from 'react'
import type { ImportPickItem } from '../lib/import'

type Props = {
  open: boolean
  zipName: string
  items: ImportPickItem[]
  busy?: boolean
  onClose: () => void
  onPick: (path: string) => void
  /** Persist every label in the zip as a library / gallery template. */
  onImportAllAsTemplates?: () => void
}

function folderOf(path: string): string {
  const i = path.replace(/\\/g, '/').lastIndexOf('/')
  return i >= 0 ? path.slice(0, i) : ''
}

export function ImportPicker({
  open,
  zipName,
  items,
  busy = false,
  onClose,
  onPick,
  onImportAllAsTemplates,
}: Props) {
  const [filter, setFilter] = useState('')

  useEffect(() => {
    if (!open) setFilter('')
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose, busy])

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (it) =>
        it.path.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        it.format.toLowerCase().includes(q),
    )
  }, [filter, items])

  if (!open) return null

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div
        className="modal import-picker-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-picker-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-header">
          <div>
            <h2 id="import-picker-title">Choose a label</h2>
            <p className="import-picker-sub">
              {items.length} labels in <strong>{zipName}</strong>
            </p>
          </div>
          <button
            type="button"
            className="btn btn-subtle btn-sm"
            onClick={onClose}
            disabled={busy}
          >
            Close
          </button>
        </header>

        <div className="import-picker-toolbar">
          <input
            type="search"
            className="import-picker-filter"
            placeholder="Filter by name or folder…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            autoFocus
            disabled={busy}
          />
        </div>

        <ul className="import-picker-list" role="listbox" aria-label="Labels in zip">
          {filtered.length === 0 && (
            <li className="import-picker-empty">No matches</li>
          )}
          {filtered.map((it) => {
            const folder = folderOf(it.path)
            return (
              <li key={it.path}>
                <button
                  type="button"
                  className="import-picker-item"
                  role="option"
                  onClick={() => onPick(it.path)}
                  disabled={busy}
                >
                  <span className="import-picker-item-main">
                    <span className="import-picker-name">{it.name}</span>
                    {folder ? (
                      <span className="import-picker-folder">{folder}</span>
                    ) : null}
                  </span>
                  <span className="import-picker-format">{it.format}</span>
                </button>
              </li>
            )
          })}
        </ul>

        {onImportAllAsTemplates && (
          <footer className="import-picker-footer">
            <p className="hint import-picker-footer-hint">
              Save the whole pack into your Ramko template library (Build →
              Templates and Govern → Saved labels). Re-import updates the same
              entries.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onImportAllAsTemplates}
              disabled={busy || items.length === 0}
            >
              {busy
                ? 'Saving templates…'
                : `Save all ${items.length} as Ramko templates`}
            </button>
          </footer>
        )}
      </div>
    </div>
  )
}
