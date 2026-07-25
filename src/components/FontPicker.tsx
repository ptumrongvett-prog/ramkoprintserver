import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  FONT_FAMILY_GROUPS,
  isCatalogFontFamily,
  labelForFontFamily,
} from '../lib/barcodeCatalog'
import { normalizeFontFamily } from '../lib/textMetrics'

/** The popup is allowed to be wider than the inspector column it hangs off. */
const POPUP_WIDTH = 300
const POPUP_MAX_HEIGHT = 380
const POPUP_MIN_HEIGHT = 180
const VIEWPORT_MARGIN = 8

type Group = { label: string; fonts: readonly string[] }

type Placement = {
  left: number
  top: number
  width: number
  maxHeight: number
}

/** Anchor under the trigger, flipping up and clamping so it stays on-screen. */
function placePopup(anchor: DOMRect): Placement {
  const width = Math.min(POPUP_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2)
  const left = Math.max(
    VIEWPORT_MARGIN,
    Math.min(anchor.left, window.innerWidth - width - VIEWPORT_MARGIN),
  )
  const room = {
    below: window.innerHeight - anchor.bottom - VIEWPORT_MARGIN,
    above: anchor.top - VIEWPORT_MARGIN,
  }
  const flipUp = room.below < POPUP_MIN_HEIGHT && room.above > room.below
  const maxHeight = Math.min(
    POPUP_MAX_HEIGHT,
    Math.max(POPUP_MIN_HEIGHT, flipUp ? room.above : room.below),
  )
  return {
    left,
    top: flipUp ? Math.max(VIEWPORT_MARGIN, anchor.top - maxHeight - 4) : anchor.bottom + 4,
    width,
    maxHeight,
  }
}

function matches(font: string, groupLabel: string, query: string): boolean {
  return (
    labelForFontFamily(font).toLowerCase().includes(query) ||
    font.toLowerCase().includes(query) ||
    groupLabel.toLowerCase().includes(query)
  )
}

type Props = {
  value: string
  onChange: (family: string) => void
  /** Accessible name; the visible caption lives in the surrounding field. */
  ariaLabel?: string
}

/**
 * Font menu that previews every family in its own typeface.
 *
 * A native <select> paints every option in the system UI font, so the only
 * way to tell Garamond from Rockwell was to apply it and look at the canvas.
 */
export function FontPicker({ value, onChange, ariaLabel = 'Font' }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [placement, setPlacement] = useState<Placement | null>(null)

  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const baseId = useId()
  const listboxId = `${baseId}-listbox`
  const optionId = (i: number) => `${baseId}-opt-${i}`

  /** A family carried in from a Bartender import stays visible and selectable. */
  const catalog = useMemo<readonly Group[]>(() => {
    const groups = FONT_FAMILY_GROUPS as readonly Group[]
    return isCatalogFontFamily(value)
      ? groups
      : [{ label: 'Imported', fonts: [value] }, ...groups]
  }, [value])

  const groups = useMemo<Group[]>(() => {
    const q = query.trim().toLowerCase()
    if (!q) return catalog.map((g) => ({ label: g.label, fonts: g.fonts }))
    return catalog
      .map((g) => ({
        label: g.label,
        fonts: g.fonts.filter((f) => matches(f, g.label, q)),
      }))
      .filter((g) => g.fonts.length > 0)
  }, [catalog, query])

  const flat = useMemo(() => groups.flatMap((g) => g.fonts), [groups])

  const reposition = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (rect) setPlacement(placePopup(rect))
  }, [])

  function openMenu() {
    reposition()
    setQuery('')
    setOpen(true)
  }

  const closeMenu = useCallback((refocus = true) => {
    setOpen(false)
    setQuery('')
    if (refocus) triggerRef.current?.focus()
  }, [])

  function commit(family: string) {
    onChange(family)
    closeMenu()
  }

  // Land on the current font so arrow keys start from what is applied.
  useEffect(() => {
    if (!open) return
    const at = flat.indexOf(value)
    setActiveIndex(at >= 0 ? at : 0)
    // Only when the menu opens — typing re-seeds via the query effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (open) setActiveIndex(0)
  }, [query, open])

  useLayoutEffect(() => {
    if (!open) return
    reposition()
    searchRef.current?.focus()
  }, [open, reposition])

  // Keep the popup glued to the trigger when the inspector column scrolls.
  useEffect(() => {
    if (!open) return
    const onScroll = () => reposition()
    window.addEventListener('resize', onScroll)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', onScroll)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, reposition])

  useEffect(() => {
    if (!open) return
    const onDown = (e: Event) => {
      const target = e.target as Node
      if (popupRef.current?.contains(target)) return
      if (triggerRef.current?.contains(target)) return
      closeMenu(false)
    }
    // Capture so the Konva stage cannot swallow the outside click.
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [open, closeMenu])

  useEffect(() => {
    if (!open) return
    listRef.current
      ?.querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex, groups])

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeMenu()
      return
    }
    if (e.key === 'Tab') {
      // Focus trap: the search field is the only tab stop while open.
      e.preventDefault()
      searchRef.current?.focus()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const pick = flat[activeIndex]
      if (pick) commit(pick)
      return
    }
    const step =
      e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step) {
      e.preventDefault()
      if (!flat.length) return
      setActiveIndex((i) => (i + step + flat.length) % flat.length)
      return
    }
    if (e.key === 'Home' || e.key === 'PageUp') {
      e.preventDefault()
      setActiveIndex(0)
    } else if (e.key === 'End' || e.key === 'PageDown') {
      e.preventDefault()
      setActiveIndex(Math.max(0, flat.length - 1))
    }
  }

  let index = -1

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className="font-picker-trigger"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            openMenu()
          }
        }}
      >
        <span
          className="font-picker-current"
          style={{ fontFamily: normalizeFontFamily(value) }}
        >
          {labelForFontFamily(value)}
        </span>
        <span className="font-picker-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && placement && (
        <div
          ref={popupRef}
          className="font-picker-popup"
          style={{
            left: placement.left,
            top: placement.top,
            width: placement.width,
            maxHeight: placement.maxHeight,
          }}
          onKeyDown={onKeyDown}
        >
          <div className="font-picker-search">
            <input
              ref={searchRef}
              className="input"
              type="text"
              value={query}
              placeholder="Search fonts…"
              aria-label="Search fonts"
              aria-autocomplete="list"
              aria-controls={listboxId}
              aria-activedescendant={
                flat.length ? optionId(activeIndex) : undefined
              }
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div
            ref={listRef}
            className="font-picker-list"
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            tabIndex={-1}
          >
            {!flat.length && (
              <p className="font-picker-empty">No matching font.</p>
            )}
            {groups.map((group) => (
              <div className="font-picker-group" key={group.label}>
                <div className="font-picker-group-label" role="presentation">
                  {group.label}
                </div>
                {group.fonts.map((font) => {
                  index += 1
                  const i = index
                  const selected = font === value
                  return (
                    <div
                      key={font}
                      id={optionId(i)}
                      role="option"
                      aria-selected={selected}
                      data-active={i === activeIndex}
                      className={`font-picker-option${selected ? ' is-selected' : ''}${
                        i === activeIndex ? ' is-active' : ''
                      }`}
                      onPointerEnter={() => setActiveIndex(i)}
                      onClick={() => commit(font)}
                    >
                      <span
                        className="font-picker-name"
                        style={{ fontFamily: normalizeFontFamily(font) }}
                      >
                        {labelForFontFamily(font)}
                      </span>
                      <span className="font-picker-check" aria-hidden="true">
                        {selected ? '✓' : ''}
                      </span>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
