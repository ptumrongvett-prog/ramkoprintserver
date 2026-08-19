import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  cachePastedParts,
  loadCachedPartsCatalog,
  loadPartsCatalog,
  type PartsCatalogSource,
} from '../lib/partsCatalog'
import {
  connectGoogleSheets,
  isGoogleConnected,
  isGoogleSheetsConfigured,
} from '../lib/googleSheetsAudit'
import {
  DEFAULT_PART_APPLY_COLUMNS,
  type MasterPart,
  type PartApplyColumn,
} from '../lib/partsMaster'

type Props = {
  /** Apply chosen columns from a part onto the open label / canvas. */
  onPickPart: (part: MasterPart, columns: PartApplyColumn[]) => void
  onStatus: (msg: string) => void
  /** Highlight the part currently on the canvas. */
  activePart?: string
}

const COLUMN_CHOICES: {
  id: PartApplyColumn
  label: string
  hint: string
}[] = [
  {
    id: 'part',
    label: 'Part #',
    hint: 'PT_NUMBER / {{sku}} — e.g. (P)1035288-00-P',
  },
  {
    id: 'description',
    label: 'DESC #',
    hint: 'Follows Part # on labels that have a DESC field (Add part set)',
  },
  {
    id: 'customer',
    label: 'Customer',
    hint: 'Follows Part # on labels that have Customer (delete if unused)',
  },
]

const COLS_KEY = 'ramko-part-apply-columns-v2'

function loadSavedColumns(): PartApplyColumn[] {
  try {
    const raw = localStorage.getItem(COLS_KEY)
    if (!raw) return [...DEFAULT_PART_APPLY_COLUMNS]
    const parsed = JSON.parse(raw) as PartApplyColumn[]
    if (!Array.isArray(parsed) || !parsed.length) {
      return [...DEFAULT_PART_APPLY_COLUMNS]
    }
    return parsed.filter((c) =>
      COLUMN_CHOICES.some((ch) => ch.id === c),
    ) as PartApplyColumn[]
  } catch {
    return [...DEFAULT_PART_APPLY_COLUMNS]
  }
}

function saveColumns(cols: PartApplyColumn[]) {
  localStorage.setItem(COLS_KEY, JSON.stringify(cols))
}

function sourceLabel(source: PartsCatalogSource, tab?: string): string {
  switch (source) {
    case 'google-sheet':
      return tab ? `Google Sheet · ${tab}` : 'Google Sheet'
    case 'parts-master':
      return 'Parts Master'
    case 'paste':
      return 'Pasted table'
    case 'cache':
      return 'Saved list'
  }
}

/** Searchable Part# / DESC list — right-click to choose columns, then OK → canvas. */
export function PartPickerPanel({ onPickPart, onStatus, activePart }: Props) {
  const [parts, setParts] = useState<MasterPart[]>(() => {
    return loadCachedPartsCatalog()?.parts ?? []
  })
  const [source, setSource] = useState<PartsCatalogSource | null>(() => {
    return loadCachedPartsCatalog()?.source ?? null
  })
  const [tab, setTab] = useState<string | undefined>(() => {
    return loadCachedPartsCatalog()?.tab
  })
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [pickTarget, setPickTarget] = useState<MasterPart | null>(null)
  const [columns, setColumns] = useState<PartApplyColumn[]>(loadSavedColumns)

  async function refresh(interactive = true) {
    setBusy(true)
    setError(null)
    try {
      const res = await loadPartsCatalog({ interactive })
      setParts(res.parts)
      setSource(res.source)
      setTab(res.tab)
      onStatus(
        res.parts.length
          ? `Loaded ${res.parts.length} part(s) from ${sourceLabel(res.source, res.tab)}`
          : 'Parts sheet loaded — no Part# rows found',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load parts')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (parts.length) return
    void refresh(false).catch(() => {
      /* silent — show Connect / paste */
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount hydrate only
  }, [])

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return parts
    return parts.filter(
      (p) =>
        p.part.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.customer.toLowerCase().includes(q),
    )
  }, [parts, filter])

  function openColumnPicker(part: MasterPart) {
    setPickTarget(part)
    setColumns(loadSavedColumns())
  }

  function toggleColumn(id: PartApplyColumn) {
    setColumns((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id],
    )
  }

  function confirmPick() {
    if (!pickTarget || !columns.length) return
    saveColumns(columns)
    setActiveId(pickTarget.id)
    onPickPart(pickTarget, columns)
    setPickTarget(null)
  }

  return (
    <section className="part-picker">
      <h2>Part number</h2>
      <p className="hint">
        Click or right-click a Part # → choose columns → OK — details appear on
        the canvas. Shared via the master relay after Load sheet.
      </p>

      <div className="part-picker-toolbar">
        <div className="input-wrap part-picker-search">
          <input
            className="input"
            type="search"
            value={filter}
            placeholder="Search Part # or DESC"
            aria-label="Search parts"
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={busy}
          onClick={() => void refresh(true)}
        >
          {busy ? 'Loading…' : 'Load parts'}
        </button>
        {isGoogleSheetsConfigured() && !isGoogleConnected() && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => {
              void (async () => {
                setBusy(true)
                try {
                  await connectGoogleSheets()
                  await refresh(true)
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : 'Google connect failed',
                  )
                } finally {
                  setBusy(false)
                }
              })()
            }}
          >
            Connect Google
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setPasteOpen((v) => !v)}
        >
          Paste
        </button>
      </div>

      {source && (
        <p className="hint part-picker-meta">
          {parts.length} part{parts.length === 1 ? '' : 's'} ·{' '}
          {sourceLabel(source, tab)}
          {filter.trim() ? ` · ${visible.length} shown` : ''}
        </p>
      )}

      {error && (
        <p className="hint warn-hint" role="alert">
          {error}
        </p>
      )}

      {pasteOpen && (
        <div className="part-picker-paste">
          <textarea
            className="input"
            rows={5}
            placeholder="Paste Part# and DESC# (tab or comma)…"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!pasteText.trim()}
            onClick={() => {
              try {
                const res = cachePastedParts(pasteText)
                setParts(res.parts)
                setSource(res.source)
                setTab(undefined)
                setPasteOpen(false)
                setPasteText('')
                setError(null)
                onStatus(`Pasted ${res.parts.length} part(s)`)
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Paste failed')
              }
            }}
          >
            Use pasted list
          </button>
        </div>
      )}

      <div className="part-picker-list" role="listbox" aria-label="Parts">
        {visible.map((part) => {
          const active =
            part.id === activeId ||
            (activePart &&
              part.part.trim().toLowerCase() === activePart.trim().toLowerCase())
          return (
            <div
              key={part.id}
              role="option"
              aria-selected={Boolean(active)}
              className={`part-picker-row${active ? ' is-active' : ''}`}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                openColumnPicker(part)
              }}
              onPointerUp={(e) => {
                // Some pads / browsers swallow contextmenu; button 2 = right.
                if (e.button === 2) {
                  e.preventDefault()
                  openColumnPicker(part)
                }
              }}
            >
              <button
                type="button"
                className="part-picker-row-main"
                onClick={() => openColumnPicker(part)}
                title="Choose columns to put on the canvas"
              >
                <span className="part-picker-part">{part.part}</span>
                <span className="part-picker-desc">
                  {part.description || '—'}
                </span>
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm part-picker-cols-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  openColumnPicker(part)
                }}
                title="Choose columns"
              >
                Columns
              </button>
            </div>
          )
        })}
        {!visible.length && !busy && (
          <p className="hint part-picker-empty">
            {parts.length
              ? 'No parts match this search.'
              : 'Load the Google Sheet or paste Part# / DESC# to begin.'}
          </p>
        )}
      </div>

      {pickTarget &&
        createPortal(
          <div
            className="modal-backdrop part-column-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPickTarget(null)
            }}
          >
            <div
              className="modal part-column-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="part-column-title"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <header className="modal-header">
                <h2 id="part-column-title">Put on label</h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setPickTarget(null)}
                >
                  Close
                </button>
              </header>
              <p className="section-lead">
                <strong>{pickTarget.part}</strong>
                {pickTarget.description
                  ? ` — ${pickTarget.description}`
                  : null}
              </p>
              <p className="hint">
                Choose which columns to place on the canvas:
              </p>
              <div className="part-column-choices">
                {COLUMN_CHOICES.map((ch) => (
                  <label key={ch.id} className="check part-column-choice">
                    <input
                      type="checkbox"
                      checked={columns.includes(ch.id)}
                      onChange={() => toggleColumn(ch.id)}
                    />
                    <span>
                      <strong>{ch.label}</strong>
                      <span className="hint">{ch.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setPickTarget(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!columns.length}
                  onClick={confirmPick}
                >
                  OK — show on canvas
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  )
}
