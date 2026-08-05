import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

type Props = {
  x: number
  y: number
  onClose: () => void
  children: ReactNode
}

const PAD = 8
const MIN_W = 200

/** Keep a fixed menu fully inside the viewport (flip above / left when needed). */
function clampMenuPos(
  x: number,
  y: number,
  w: number,
  h: number,
): { left: number; top: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight
  let left = x
  let top = y
  if (left + w > vw - PAD) left = Math.max(PAD, vw - w - PAD)
  if (left < PAD) left = PAD
  // Prefer opening upward when there is not enough room below the click.
  if (top + h > vh - PAD) {
    top = Math.max(PAD, y - h)
  }
  if (top + h > vh - PAD) {
    top = Math.max(PAD, vh - h - PAD)
  }
  if (top < PAD) top = PAD
  return { left, top }
}

/** Ported from control-cabinet-studio ContextMenu — click-outside + Esc to close. */
export function ContextMenu({ x, y, onClose, children }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const clickRef = useRef({ x, y })
  clickRef.current = { x, y }
  const [pos, setPos] = useState(() => clampMenuPos(x, y, MIN_W, 280))

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return

    const place = () => {
      const { width, height } = el.getBoundingClientRect()
      const next = clampMenuPos(
        clickRef.current.x,
        clickRef.current.y,
        width,
        height,
      )
      setPos((prev) =>
        prev.left === next.left && prev.top === next.top ? prev : next,
      )
    }

    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    return () => ro.disconnect()
  }, [x, y])

  useEffect(() => {
    const close = () => onCloseRef.current()

    const onDown = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    const onResize = () => {
      const el = ref.current
      if (!el) return
      const { width, height } = el.getBoundingClientRect()
      setPos(clampMenuPos(x, y, width, height))
    }

    // Defer so the opening contextmenu / pointer sequence does not immediately dismiss.
    // Capture phase so Konva / stopPropagation cannot swallow the outside click.
    const t = window.setTimeout(() => {
      document.addEventListener('pointerdown', onDown, true)
      document.addEventListener('mousedown', onDown, true)
    }, 0)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', onResize)

    return () => {
      window.clearTimeout(t)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
    }
  }, [x, y])

  return (
    <div
      className="context-menu"
      style={{ left: pos.left, top: pos.top }}
      ref={ref}
      role="menu"
    >
      {children}
    </div>
  )
}
