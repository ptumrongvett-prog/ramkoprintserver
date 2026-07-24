import { useEffect, useRef, type ReactNode } from 'react'

type Props = {
  x: number
  y: number
  onClose: () => void
  children: ReactNode
}

/** Ported from control-cabinet-studio ContextMenu — click-outside + Esc to close. */
export function ContextMenu({ x, y, onClose, children }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const close = () => onCloseRef.current()

    const onDown = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }

    // Defer so the opening contextmenu / pointer sequence does not immediately dismiss.
    // Capture phase so Konva / stopPropagation cannot swallow the outside click.
    const t = window.setTimeout(() => {
      document.addEventListener('pointerdown', onDown, true)
      document.addEventListener('mousedown', onDown, true)
    }, 0)
    window.addEventListener('keydown', onKey)

    return () => {
      window.clearTimeout(t)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const left = Math.min(x, window.innerWidth - 240)
  const top = Math.min(y, window.innerHeight - 280)

  return (
    <div className="context-menu" style={{ left, top }} ref={ref} role="menu">
      {children}
    </div>
  )
}
