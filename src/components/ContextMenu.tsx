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

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const t = setTimeout(() => window.addEventListener('mousedown', onDown), 0)
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(t)
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const left = Math.min(x, window.innerWidth - 240)
  const top = Math.min(y, window.innerHeight - 280)

  return (
    <div className="context-menu" style={{ left, top }} ref={ref} role="menu">
      {children}
    </div>
  )
}
