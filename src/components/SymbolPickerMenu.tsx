import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  LABEL_SYMBOLS,
  LABEL_SYMBOL_GROUPS,
  SAFETY_GROUPS,
  labelSymbolPreviewSrc,
  type LabelSymbolGroup,
  type LabelSymbolId,
} from '../lib/labelSymbols'

type Props = {
  x: number
  y: number
  onClose: () => void
  onPick: (id: LabelSymbolId) => void
}

/**
 * Right-click → Add symbol… — pick GHS / safety / packaging pictograms.
 */
export function SymbolPickerMenu({ x, y, onClose, onPick }: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  const [group, setGroup] = useState<LabelSymbolGroup | 'all' | 'safety'>(
    'safety',
  )
  const [filter, setFilter] = useState('')

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return LABEL_SYMBOLS.filter((s) => {
      if (group === 'safety') {
        if (!SAFETY_GROUPS.includes(s.group)) return false
      } else if (group !== 'all' && s.group !== group) {
        return false
      }
      if (!q) return true
      return (
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.group.toLowerCase().includes(q)
      )
    })
  }, [group, filter])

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
  }, [x, y, group, filter, visible.length])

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
      id="symbol-picker"
      ref={rootRef}
      className="symbol-picker"
      style={{ left: pos.left, top: pos.top }}
      role="menu"
      aria-label="Add symbol"
    >
      <header className="symbol-picker-head">
        <strong>Add symbol</strong>
        <span className="hint">
          {visible.length} symbols · Safety / GHS / packaging
        </span>
      </header>

      <div className="input-wrap">
        <input
          className="input"
          type="search"
          autoFocus
          value={filter}
          placeholder="Search safety symbols…"
          aria-label="Search symbols"
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      <div className="symbol-picker-tabs" role="tablist" aria-label="Symbol groups">
        <button
          type="button"
          role="tab"
          aria-selected={group === 'all'}
          className={`symbol-picker-tab${group === 'all' ? ' is-active' : ''}`}
          onClick={() => setGroup('all')}
        >
          All
        </button>
        {LABEL_SYMBOL_GROUPS.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={group === g.id}
            className={`symbol-picker-tab${group === g.id ? ' is-active' : ''}`}
            onClick={() => setGroup(g.id)}
          >
            {g.label}
          </button>
        ))}
      </div>

      <div className="symbol-picker-grid" role="listbox">
        {visible.map((sym) => (
          <button
            key={`${sym.group}-${sym.id}-${sym.name}`}
            type="button"
            role="option"
            className="symbol-picker-cell"
            title={`${sym.id} · ${sym.name}`}
            onClick={() => {
              onPick(sym.id)
              onClose()
            }}
          >
            <img
              src={labelSymbolPreviewSrc(sym.id)}
              alt={sym.name}
              width={48}
              height={48}
              draggable={false}
            />
            <span className="symbol-picker-label">{sym.name}</span>
          </button>
        ))}
        {!visible.length && (
          <p className="hint symbol-picker-empty">No symbols match this search.</p>
        )}
      </div>
    </div>,
    document.body,
  )
}
