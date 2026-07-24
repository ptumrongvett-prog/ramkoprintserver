import { useEffect, useState } from 'react'
import { Image as KonvaImage } from 'react-konva'
import type { BarcodeElement } from '../types/label'
import { renderBarcodeDataUrl } from '../lib/barcode'
import { mmToPx, SCREEN_PX_PER_MM } from '../lib/units'
import { resolveTemplate } from '../lib/resolve'
import { tokenColor } from '../lib/theme'

type Props = {
  element: BarcodeElement
  data: Record<string, string>
  selected: boolean
  onSelect: () => void
  onChange: (patch: Partial<BarcodeElement>) => void
}

export function BarcodeImage({
  element,
  data,
  selected,
  onSelect,
  onChange,
}: Props) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const text = resolveTemplate(element.value, data)
  const w = mmToPx(element.w)
  const h = mmToPx(element.h)

  useEffect(() => {
    let alive = true
    renderBarcodeDataUrl({
      symbology: element.symbology,
      text,
      widthPx: w,
      heightPx: h,
      humanReadable: element.humanReadable,
    }).then((url) => {
      const img = new window.Image()
      img.onload = () => {
        if (alive) setImage(img)
      }
      img.src = url
    })
    return () => {
      alive = false
    }
  }, [element.symbology, element.humanReadable, text, w, h])

  return (
    <KonvaImage
      id={element.id}
      image={image ?? undefined}
      x={mmToPx(element.x)}
      y={mmToPx(element.y)}
      width={w}
      height={h}
      rotation={element.rotation || 0}
      draggable
      stroke={selected ? tokenColor('--color-accent', '#D0D0D0') : undefined}
      strokeWidth={selected ? 2 : 0}
      onClick={onSelect}
      onTap={onSelect}
      onDragEnd={(e) => {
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
        onChange({
          x: node.x() / SCREEN_PX_PER_MM,
          y: node.y() / SCREEN_PX_PER_MM,
          w: Math.max(4, (node.width() * scaleX) / SCREEN_PX_PER_MM),
          h: Math.max(4, (node.height() * scaleY) / SCREEN_PX_PER_MM),
          rotation: node.rotation(),
        })
      }}
    />
  )
}
