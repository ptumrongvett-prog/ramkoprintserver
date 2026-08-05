import { useEffect, useState } from 'react'
import type Konva from 'konva'
import { Image as KonvaImage } from 'react-konva'
import type { BarcodeElement, LabelDocument } from '../types/label'
import {
  BARCODE_RENDER_PX_PER_MM,
  isSquareBarcodeSymbology,
  renderBarcodeDataUrl,
  squareBarcodeSize,
} from '../lib/barcode'
import { mmToPx, SCREEN_PX_PER_MM } from '../lib/units'
import { resolveBarcodePayload } from '../lib/resolve'
/** Clear red outline when selected (matches LabelCanvas SELECTION_STROKE). */
const SELECTION_STROKE = '#E11D48'

type Props = {
  element: BarcodeElement
  data: Record<string, string>
  /** Needed so QR formulas like `[TEXT1]:[TEXT2]` can resolve. */
  doc?: LabelDocument | null
  selected: boolean
  opacity?: number
  draggable?: boolean
  selectionStrokeWidth?: number
  /** Screen px — may be live drag coords from the parent. */
  x: number
  y: number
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
  doc = null,
  selected,
  opacity = 1,
  draggable = true,
  selectionStrokeWidth = 2,
  x,
  y,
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
  const text = resolveBarcodePayload(
    element.value,
    data,
    doc,
    element.symbology,
  )
  const square = isSquareBarcodeSymbology(element.symbology)
  const sized = squareBarcodeSize(element.symbology, element.w, element.h)
  // On-canvas size (CSS px). Source image is rendered denser for sharp bars.
  const displayW = mmToPx(sized.w)
  const displayH = mmToPx(sized.h)
  const renderW = Math.max(8, Math.round(sized.w * BARCODE_RENDER_PX_PER_MM))
  const renderH = Math.max(8, Math.round(sized.h * BARCODE_RENDER_PX_PER_MM))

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
      widthPx: renderW,
      heightPx: renderH,
      pxPerMm: BARCODE_RENDER_PX_PER_MM,
      humanReadable: element.humanReadable,
      fontFamily: element.fontFamily,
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
  }, [
    element.symbology,
    element.humanReadable,
    element.fontFamily,
    element.value,
    text,
    renderW,
    renderH,
  ])

  return (
    <KonvaImage
      id={element.id}
      image={image ?? undefined}
      x={x}
      y={y}
      width={displayW}
      height={displayH}
      // Nearest-neighbor + no buffer pass — 1-bit barcode stays razor-sharp.
      imageSmoothingEnabled={false}
      perfectDrawEnabled={false}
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
      onDragStart={(e) => {
        e.cancelBubble = true
        onDragStartExtra?.()
      }}
      onDragMove={(e) => {
        e.cancelBubble = true
        onDragMoveExtra?.(e)
      }}
      onContextMenu={(e) => {
        e.evt.preventDefault()
        e.cancelBubble = true
        onSelect(false)
        onContextMenu?.({ evt: e.evt })
      }}
      onDragEnd={(e) => {
        e.cancelBubble = true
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
