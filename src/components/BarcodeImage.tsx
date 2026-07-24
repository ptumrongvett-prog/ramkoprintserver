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
/** Clear red outline when selected (matches LabelCanvas SELECTION_STROKE). */
const SELECTION_STROKE = '#E11D48'

type Props = {
  element: BarcodeElement
  data: Record<string, string>
  selected: boolean
  opacity?: number
  draggable?: boolean
  selectionStrokeWidth?: number
  onSelect: (additive?: boolean) => void
  /** Click (not drag) — focus the inspector value field. */
  onEditFocus?: () => void
  onActivate?: () => void
  onChange: (patch: Partial<BarcodeElement>) => void
  onDragStartExtra?: () => void
  onDragMoveExtra?: (e: Konva.KonvaEventObject<DragEvent>) => void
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
  selectionStrokeWidth = 2,
  onSelect,
  onEditFocus,
  onActivate: _onActivate,
  onChange,
  onDragStartExtra,
  onDragMoveExtra,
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
      stroke={selected ? SELECTION_STROKE : undefined}
      strokeWidth={selected ? selectionStrokeWidth : 0}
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
      onDragMove={onDragMoveExtra}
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
    />
  )
}
