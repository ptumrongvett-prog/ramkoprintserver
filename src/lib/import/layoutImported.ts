import type { LabelElement } from '../../types/label'
import { newId } from '../id'
import { fullBleedBorder } from '../labelLayout'
import { clampElementToLabel, type LabelSize } from '../reflowLabel'
import { mapBarTenderSymbology } from './bartenderMap'

export type ImportedObject = {
  kind: 'text' | 'barcode' | 'image' | 'rect' | 'line'
  name?: string
  value: string
  symbology?: string
  humanReadable?: boolean
  x?: number
  y?: number
  w?: number
  h?: number
  rotation?: number
  fontSize?: number
  bold?: boolean
}

export function layoutImportedObjects(
  size: LabelSize,
  objects: ImportedObject[],
  dpi = 203,
): LabelElement[] {
  const m = 4
  const border = fullBleedBorder(size)
  const usable = objects.filter((o) => o.kind !== 'rect' || o.w !== size.w)

  const hasGeometry = usable.some(
    (o) => o.x != null && o.y != null && o.w != null && o.h != null,
  )

  if (hasGeometry) {
    const els: LabelElement[] = [border]
    for (const o of usable) {
      const el = objectToElement(o, size, dpi)
      if (el) els.push(clampElementToLabel(el, size))
    }
    return els
  }

  let y = m
  const els: LabelElement[] = [border]
  const innerW = size.w - m * 2

  for (const o of usable) {
    if (o.kind === 'line') {
      const h = 0.5
      els.push(
        clampElementToLabel(
          {
            id: newId('line'),
            type: 'line',
            x: m,
            y: y,
            w: innerW,
            h,
            stroke: '#0B1F1A',
            strokeWidth: 0.35,
          },
          size,
        ),
      )
      y += 2
      continue
    }

    if (o.kind === 'barcode') {
      const h = Math.min(22, (size.h - y - m) * 0.35, 28)
      const w = Math.min(innerW, o.kind === 'barcode' ? innerW * 0.85 : innerW)
      els.push(
        clampElementToLabel(
          {
            id: newId('barcode'),
            type: 'barcode',
            x: m,
            y,
            w: Math.max(20, w),
            h: Math.max(10, h),
            value: o.value,
            symbology: mapBarTenderSymbology(o.symbology),
            humanReadable: o.humanReadable ?? true,
          },
          size,
        ),
      )
      y += h + 3
      continue
    }

    if (o.kind === 'image') {
      const isPreview = /bartender preview/i.test(o.name ?? '')
      if (isPreview) {
        const pad = Math.min(m, 2)
        const imgW = Math.max(4, size.w - pad * 2)
        const shortSide = Math.min(size.w, size.h)
        // Small stock: preview is the useful artifact — fill the label.
        if (shortSide <= 30) {
          els.push(
            clampElementToLabel(
              {
                id: newId('image'),
                type: 'image',
                x: pad,
                y: pad,
                w: imgW,
                h: Math.max(4, size.h - pad * 2),
                src: o.value.startsWith('data:') ? o.value : '',
                name: o.name ?? 'image',
              },
              size,
            ),
          )
          return els
        }
        const imgH = Math.min(size.h - y - m, Math.max(16, size.h * 0.42))
        els.push(
          clampElementToLabel(
            {
              id: newId('image'),
              type: 'image',
              x: m,
              y,
              w: innerW,
              h: imgH,
              src: o.value.startsWith('data:') ? o.value : '',
              name: o.name ?? 'image',
            },
            size,
          ),
        )
        y += imgH + 3
        continue
      }
      const side = Math.min(24, innerW * 0.4, size.h - y - m)
      if (side < 6) continue
      els.push(
        clampElementToLabel(
          {
            id: newId('image'),
            type: 'image',
            x: m,
            y,
            w: side,
            h: side,
            src: o.value.startsWith('data:') ? o.value : '',
            name: o.name ?? 'image',
          },
          size,
        ),
      )
      y += side + 3
      continue
    }

    const lineH = Math.min(8, Math.max(4, (size.h - y - m) / 4))
    const fontSize = o.fontSize ?? Math.min(4, lineH * 0.55)
    els.push(
      clampElementToLabel(
        {
          id: newId('text'),
          type: 'text',
          x: m,
          y,
          w: innerW,
          h: lineH,
          value: o.value,
          fontSize,
          fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
          bold: o.bold,
          color: '#0B1F1A',
        },
        size,
      ),
    )
    y += lineH + 2
    if (y > size.h - m - 4) break
  }

  return els
}

function objectToElement(
  o: ImportedObject,
  _size: LabelSize,
  _dpi: number,
): LabelElement | null {
  const x = o.x ?? 4
  const y = o.y ?? 4
  const w = o.w ?? 40
  const h = o.h ?? 10

  switch (o.kind) {
    case 'text':
      return {
        id: newId('text'),
        type: 'text',
        x,
        y,
        w,
        h,
        value: o.value,
        fontSize: o.fontSize ?? 3.5,
        fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
        bold: o.bold,
        color: '#0B1F1A',
        rotation: o.rotation,
      }
    case 'barcode':
      return {
        id: newId('barcode'),
        type: 'barcode',
        x,
        y,
        w,
        h,
        value: o.value,
        symbology: mapBarTenderSymbology(o.symbology),
        humanReadable: o.humanReadable ?? true,
        rotation: o.rotation,
      }
    case 'image':
      return {
        id: newId('image'),
        type: 'image',
        x,
        y,
        w,
        h,
        src: o.value,
        name: o.name,
        rotation: o.rotation,
      }
    case 'line':
      return {
        id: newId('line'),
        type: 'line',
        x,
        y,
        w,
        h: o.h ?? 0.5,
        stroke: '#0B1F1A',
        strokeWidth: 0.4,
        rotation: o.rotation,
      }
    case 'rect':
      return {
        id: newId('rect'),
        type: 'rect',
        x,
        y,
        w,
        h,
        fill: 'transparent',
        stroke: '#0B1F1A',
        strokeWidth: 0.3,
        rotation: o.rotation,
      }
    default:
      return null
  }
}

/** Convert ZPL dots to mm at dpi. */
export function dotsToMm(dots: number, dpi: number): number {
  return (dots / dpi) * 25.4
}

export function mmToDots(mm: number, dpi: number): number {
  return (mm / 25.4) * dpi
}
