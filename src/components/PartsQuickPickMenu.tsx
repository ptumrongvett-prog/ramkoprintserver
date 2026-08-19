import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  loadCachedPartsCatalog,
  savePartsCatalogCache,
  type PartsCatalogSource,
} from '../lib/partsCatalog'
import type { MasterPart } from '../lib/partsMaster'

type Props = {
  x: number
  y: number
  onClose: () => void
  onPick: (part: MasterPart) => void
  activePart?: string
}

function sourceLabel(source: PartsCatalogSource | null): string {
  if (!source) return 'Not loaded'
  switch (source) {
    case 'google-sheet':
      return 'Google Sheet'
    case 'parts-master':
      return 'Parts Master'
    case 'paste':
      return 'Pasted list'
    case 'cache':
      return 'Saved list'
  }
}

/** Direct relay fetch — no Google, no master-URL config. */
async function fetchPartsFromRelay(): Promise<MasterPart[]> {
  const urls: string[] = []
  if (typeof window !== 'undefined') {
    const { origin, port } = window.location
    if (port === '1420') urls.push(`${origin}/__ramko/relay/parts`)
    urls.push(`${origin.replace(/:\d+$/, '')}:17777/parts`)
  }
  urls.push('http://127.0.0.1:17777/parts')

  const tried: string[] = []
  let lastStatus = ''
  for (const url of [...new Set(urls)]) {
    tried.push(url)
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      })
      if (!res.ok) {
        lastStatus = `HTTP ${res.status} @ ${url}`
        continue
      }
      const json = (await res.json()) as { parts?: MasterPart[] }
      const parts = Array.isArray(json.parts) ? json.parts : []
      if (parts.length) return parts
      lastStatus = `empty @ ${url}`
    } catch (err) {
      lastStatus =
        err instanceof Error ? `${err.message} @ ${url}` : `fail @ ${url}`
    }
  }
  throw new Error(
    `Could not load parts (${lastStatus || 'no URL'}). Tried: ${tried.join(' → ')}`,
  )
}

/**
 * Right-click / Part… picker — loads Parts Master from the plant relay.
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
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return parts
    return parts.filter((p) => {
      const part = String(p.part ?? '').toLowerCase()
      const desc = String(p.description ?? '').toLowerCase()
      const cust = String(p.customer ?? '').toLowerCase()
      return part.includes(q) || desc.includes(q) || cust.includes(q)
    })
  }, [parts, filter])

  // Cap DOM rows until the operator searches — 872 buttons can freeze old PCs.
  const shown = useMemo(() => {
    if (filter.trim()) return visible.slice(0, 200)
    return visible.slice(0, 80)
  }, [visible, filter])

  async function refresh() {
    setBusy(true)
    setError(null)
    try {
      const list = await fetchPartsFromRelay()
      setParts(list)
      setSource('parts-master')
      try {
        savePartsCatalogCache({
          parts: list,
          source: 'parts-master',
          updatedAt: new Date().toISOString(),
        })
      } catch {
        /* quota — still show the list */
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load parts')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void refresh()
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
  }, [x, y, shown.length, busy, error])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    const onDown = (e: PointerEvent) => {
      const root = rootRef.current
      if (!root) return
      const path = typeof e.composedPath === 'function' ? e.composedPath() : []
      if (path.includes(root) || root.contains(e.target as Node)) return
      onCloseRef.current()
    }
    // Delay so the opening click / Part… button does not instantly close us.
    const timer = window.setTimeout(() => {
      document.addEventListener('pointerdown', onDown, true)
    }, 250)
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  return createPortal(
    <div
      id="parts-quick-pick"
      ref={rootRef}
      className="parts-quick-pick"
      style={{ left: pos.left, top: pos.top }}
      role="dialog"
      aria-label="Pick Part #"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <header className="parts-quick-pick-head">
        <strong>Part number</strong>
        <span className="hint">{sourceLabel(source)}</span>
      </header>

      <div className="parts-quick-pick-toolbar">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={busy}
          onClick={() => void refresh()}
        >
          {busy ? 'Loading…' : 'Load parts'}
        </button>
      </div>

      {!busy && parts.length > 0 && (
        <p className="hint">
          {parts.length.toLocaleString()} parts · {sourceLabel(source)}
          {!filter.trim() && parts.length > shown.length
            ? ` · showing first ${shown.length} — type to search`
            : ''}
        </p>
      )}

      {!busy && !parts.length && !error && (
        <p className="hint">No parts yet — press Load parts</p>
      )}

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
        {shown.map((part) => {
          const active =
            activePart &&
            String(part.part)
              .trim()
              .toLowerCase() === activePart.trim().toLowerCase()
          return (
            <button
              key={part.id || part.part}
              type="button"
              role="option"
              aria-selected={Boolean(active)}
              className={`parts-quick-pick-row${active ? ' is-active' : ''}`}
              onClick={() => {
                onPick(part)
                onCloseRef.current()
              }}
            >
              <span className="parts-quick-pick-part">{part.part}</span>
              <span className="parts-quick-pick-desc">
                {part.description || '—'}
              </span>
            </button>
          )
        })}
        {!shown.length && !busy && (
          <p className="hint parts-quick-pick-empty">
            {parts.length
              ? 'No parts match this search.'
              : 'Press Load parts.'}
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}
