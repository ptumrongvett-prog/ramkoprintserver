import { useEffect, useState } from 'react'
import type Konva from 'konva'
import { Image as KonvaImage } from 'react-konva'
import type { BarcodeElement } from '../types/label'
import {
  isSquareBarcodeSymbology,
  renderBarcodeDataUrl,
  squareBarcodeSize,
} from '../lib/barcode'
import { mmToPx, SCREEN_PX_PER_MM } from '../lib/units'
import { resolveTemplate } from '../lib/resolve'
import { tokenColor } from '../lib/theme'

type Props = {
  element: BarcodeElement
  data: Record<string, string>
  selected: boolean
  opacity?: number
  draggable?: boolean
  onSelect: (additive?: boolean) => void
  /** Click (not drag) — focus the inspector value field. */
  onEditFocus?: () => void
  onActivate?: () => void
  onChange: (patch: Partial<BarcodeElement>) => void
  onDragStartExtra?: () => void
  /** Prefer this over onChange for moves so multi-drag / snap stay consistent. */
  onDragEndPos?: (e: Konva.KonvaEventObject<DragEvent>) => void
  onContextMenu?: (e: {
    evt: { clientX: number; clientY: number; preventDefault: () => void }
  }) => void
}

export function BarcodeImage({
  element,
  data,
  selected,
  opacity = 1,
  draggable = true,
  onSelect,
  onEditFocus,
  onActivate: _onActivate,
  onChange,
  onDragStartExtra,
  onDragEndPos,
  onContextMenu,
}: Props) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const text = resolveTemplate(element.value, data)
  const square = isSquareBarcodeSymbology(element.symbology)
  const sized = squareBarcodeSize(element.symbology, element.w, element.h)
  const w = mmToPx(sized.w)
  const h = mmToPx(sized.h)

  // If a QR/DataMatrix was created with a wide linear box, snap it square once.
  useEffect(() => {
    if (!square) return
    if (Math.abs(element.w - element.h) < 0.05) return
    onChange(squareBarcodeSize(element.symbology, element.w, element.h))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when size mismatch
  }, [square, element.symbology, element.w, element.h])

  useEffect(() => {
    let alive = true
    renderBarcodeDataUrl({
      symbology: element.symbology,
      text,
      widthPx: w,
      heightPx: h,
      humanReadable: element.humanReadable,
    }).then((url) => {
      if (!alive) return
      const img = new window.Image()
      img.onload = () => {
        if (alive) setImage(img)
      }
      img.src = url
    })
    return () => {
      alive = false
    }
  }, [element.symbology, element.humanReadable, element.value, text, w, h])

  return (
    <KonvaImage
      id={element.id}
      image={image ?? undefined}
      x={mmToPx(element.x)}
      y={mmToPx(element.y)}
      width={w}
      height={h}
      rotation={element.rotation || 0}
      opacity={opacity}
      draggable={draggable}
      stroke={selected ? tokenColor('--color-accent', '#D0D0D0') : undefined}
      strokeWidth={selected ? 2 : 0}
      onMouseDown={(e) => {
        e.cancelBubble = true
        onSelect(e.evt.shiftKey)
      }}
      onDblClick={() => onEditFocus?.()}
      onDblTap={() => {
        onSelect(false)
        onEditFocus?.()
      }}
      onDragStart={() => {
        onDragStartExtra?.()
      }}
      onContextMenu={(e) => {
        e.evt.preventDefault()
        e.cancelBubble = true
        onSelect(false)
        onContextMenu?.({ evt: e.evt })
      }}
      onDragEnd={(e) => {
        if (onDragEndPos) {
          onDragEndPos(e)
          return
        }
        onChange({
          x: e.target.x() / SCREEN_PX_PER_MM,
          y: e.target.y() / SCREEN_PX_PER_MM,
        })
      }}
      onTransformEnd={(e) => {
        const node = e.target
        const scaleX = node.scaleX()
        const scaleY = node.scaleY()
        node.scaleX(1)
        node.scaleY(1)
        let nextW = Math.max(4, (node.width() * scaleX) / SCREEN_PX_PER_MM)
        let nextH = Math.max(4, (node.height() * scaleY) / SCREEN_PX_PER_MM)
        if (square) {
          const side = Math.max(nextW, nextH)
          nextW = side
          nextH = side
        }
        onChange({
          x: node.x() / SCREEN_PX_PER_MM,
          y: node.y() / SCREEN_PX_PER_MM,
          w: nextW,
          h: nextH,
          rotation: node.rotation(),
        })
      }}
    />
  )
}
