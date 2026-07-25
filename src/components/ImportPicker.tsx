import { useEffect, useMemo, useState } from 'react'
import { formatSizeInches, guessSizeFromPath } from '../lib/import/btw'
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

type SizeBucket = {
  key: string
  label: string
  area: number
  items: ImportPickItem[]
}

/** Prefer mm from zip/file contents; fall back to path WxH for older pick lists. */
function sizeForPickItem(item: ImportPickItem): {
  key: string
  label: string
  area: number
} {
  const fromContent =
    typeof item.labelWidthMm === 'number' &&
    typeof item.labelHeightMm === 'number' &&
    item.labelWidthMm > 0 &&
    item.labelHeightMm > 0
      ? { w: item.labelWidthMm, h: item.labelHeightMm }
      : null
  const size = fromContent ?? guessSizeFromPath(item.path)
  if (!size) {
    return { key: 'unknown', label: 'Unknown size', area: Number.POSITIVE_INFINITY }
  }
  return {
    key: `${size.w.toFixed(2)}x${size.h.toFixed(2)}`,
    label: formatSizeInches(size.w, size.h),
    area: size.w * size.h,
  }
}

function groupBySize(items: ImportPickItem[]): SizeBucket[] {
  const map = new Map<string, SizeBucket>()
  for (const it of items) {
    const meta = sizeForPickItem(it)
    let bucket = map.get(meta.key)
    if (!bucket) {
      bucket = { ...meta, items: [] }
      map.set(meta.key, bucket)
    }
    bucket.items.push(it)
  }
  for (const b of map.values()) {
    b.items.sort((a, b) =>
      a.path.localeCompare(b.path, undefined, { sensitivity: 'base' }),
    )
  }
  return [...map.values()].sort((a, b) => a.area - b.area || a.label.localeCompare(b.label))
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
  const [sizeFilter, setSizeFilter] = useState('all')

  useEffect(() => {
    if (!open) {
      setFilter('')
      setSizeFilter('all')
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose, busy])

  const sizeGroups = useMemo(() => groupBySize(items), [items])

  const filteredGroups = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return sizeGroups
      .filter((g) => sizeFilter === 'all' || g.key === sizeFilter)
      .map((g) => ({
        ...g,
        items: q
          ? g.items.filter(
              (it) =>
                it.path.toLowerCase().includes(q) ||
                it.name.toLowerCase().includes(q) ||
                it.format.toLowerCase().includes(q) ||
                g.label.toLowerCase().includes(q),
            )
          : g.items,
      }))
      .filter((g) => g.items.length > 0)
  }, [filter, sizeFilter, sizeGroups])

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
              {items.length} labels in <strong>{zipName}</strong> — grouped by size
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
            placeholder="Filter by name, folder, or size…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            autoFocus
            disabled={busy}
          />
        </div>

        <div
          className="imported-size-filters import-picker-size-filters"
          role="toolbar"
          aria-label="Filter by label size"
        >
          <button
            type="button"
            className={`imported-size-chip${sizeFilter === 'all' ? ' is-active' : ''}`}
            onClick={() => setSizeFilter('all')}
            disabled={busy}
          >
            All
          </button>
          {sizeGroups.map((g) => (
            <button
              key={g.key}
              type="button"
              className={`imported-size-chip${sizeFilter === g.key ? ' is-active' : ''}`}
              onClick={() => setSizeFilter(g.key)}
              disabled={busy}
            >
              {g.label}
              <span className="imported-size-chip-count">{g.items.length}</span>
            </button>
          ))}
        </div>

        <ul className="import-picker-list" role="listbox" aria-label="Labels in zip">
          {filteredGroups.length === 0 && (
            <li className="import-picker-empty">No matches</li>
          )}
          {filteredGroups.map((group) => (
            <li key={group.key} className="import-picker-size-group">
              <div className="import-picker-size-head">{group.label}</div>
              <ul className="import-picker-size-items">
                {group.items.map((it) => (
                  <li key={it.path}>
                    <button
                      type="button"
                      className="import-picker-item"
                      role="option"
                      onClick={() => onPick(it.path)}
                      disabled={busy}
                    >
                      <span className="import-picker-item-main">
                        <span className="import-picker-size-primary">
                          {group.label}
                        </span>
                        <span className="import-picker-name">{it.name}</span>
                        <span className="import-picker-folder">{it.path}</span>
                      </span>
                      <span className="import-picker-format">{it.format}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>

        {onImportAllAsTemplates && (
          <footer className="import-picker-footer">
            <p className="hint import-picker-footer-hint">
              Save the whole pack into your Ramko template library (Build →
              Templates and Govern → Saved labels). Re-import updates the same
              entries and refreshes label sizes from zip contents /
              TemplateSize.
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
