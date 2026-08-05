import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  loadCachedPartsCatalog,
  loadPartsCatalog,
  type PartsCatalogSource,
} from '../lib/partsCatalog'
import {
  connectGoogleSheets,
  isGoogleConnected,
  isGoogleSheetsConfigured,
} from '../lib/googleSheetsAudit'
import type { MasterPart } from '../lib/partsMaster'

type Props = {
  x: number
  y: number
  onClose: () => void
  onPick: (part: MasterPart) => void
  activePart?: string
}

function sourceLabel(source: PartsCatalogSource | null, tab?: string): string {
  if (!source) return 'No sheet loaded'
  switch (source) {
    case 'google-sheet':
      return tab ? `Sheet · ${tab}` : 'Google Sheet'
    case 'parts-master':
      return 'Parts Master'
    case 'paste':
      return 'Pasted list'
    case 'cache':
      return 'Saved list'
  }
}

/**
 * Right-click picker for Barcode data — Load sheet + choose a Part #.
 */
export function PartsQuickPickMenu({
  x,
  y,
  onClose,
  onPick,
  activePart,
}: Props) {
  const cached = loadCachedPartsCatalog()
  const [parts, setParts] = useState<MasterPart[]>(() => cached?.parts ?? [])
  const [source, setSource] = useState<PartsCatalogSource | null>(
    () => cached?.source ?? null,
  )
  const [tab, setTab] = useState<string | undefined>(() => cached?.tab)
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  async function refresh(interactive = true) {
    setBusy(true)
    setError(null)
    try {
      const res = await loadPartsCatalog({ interactive })
      setParts(res.parts)
      setSource(res.source)
      setTab(res.tab)
      if (!res.parts.length) {
        setError('Sheet loaded — no Part# rows found')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load parts')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (parts.length) return
    void refresh(false).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open hydrate only
  }, [])

  const rootRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const pad = 8
    const { width, height } = el.getBoundingClientRect()
    let left = x
    let top = y
    if (left + width > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - width - pad)
    }
    if (top + height > window.innerHeight - pad) {
      top = Math.max(pad, y - height)
    }
    if (top + height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - height - pad)
    }
    if (top < pad) top = pad
    if (left < pad) left = pad
    setPos({ left, top })
  }, [x, y, parts.length, busy, error])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const onDown = (e: Event) => {
      const t = e.target as Node
      const root = rootRef.current
      if (root && !root.contains(t)) onClose()
    }
    const timer = window.setTimeout(() => {
      document.addEventListener('pointerdown', onDown, true)
    }, 0)
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return createPortal(
    <div
      id="parts-quick-pick"
      ref={rootRef}
      className="parts-quick-pick"
      style={{ left: pos.left, top: pos.top }}
      role="menu"
      aria-label="Pick Part # for barcode"
    >
      <header className="parts-quick-pick-head">
        <strong>Part number</strong>
        <span className="hint">{sourceLabel(source, tab)}</span>
      </header>

      <div className="parts-quick-pick-toolbar">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={busy}
          onClick={() => void refresh(true)}
        >
          {busy ? 'Loading…' : 'Load sheet'}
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
      </div>

      <div className="input-wrap">
        <input
          className="input"
          type="search"
          autoFocus
          value={filter}
          placeholder="Search Part #"
          aria-label="Search Part #"
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      {error && (
        <p className="hint warn-hint" role="alert">
          {error}
        </p>
      )}

      <div className="parts-quick-pick-list" role="listbox">
        {visible.map((part) => {
          const active =
            activePart &&
            part.part.trim().toLowerCase() === activePart.trim().toLowerCase()
          return (
            <button
              key={part.id}
              type="button"
              role="option"
              aria-selected={Boolean(active)}
              className={`parts-quick-pick-row${active ? ' is-active' : ''}`}
              onClick={() => {
                onPick(part)
                onClose()
              }}
            >
              <span className="parts-quick-pick-part">{part.part}</span>
              <span className="parts-quick-pick-desc">
                {part.description || '—'}
              </span>
            </button>
          )
        })}
        {!visible.length && !busy && (
          <p className="hint parts-quick-pick-empty">
            {parts.length
              ? 'No parts match this search.'
              : 'Load sheet to choose a Part #.'}
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}
