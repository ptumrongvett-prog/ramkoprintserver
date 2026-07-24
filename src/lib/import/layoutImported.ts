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

  // Share the label between every object instead of laying them out at a fixed
  // height and dropping whatever runs past the bottom edge.
  const gap = 1.2
  const weightOf = (o: ImportedObject) =>
    o.kind === 'barcode' ? 2.4 : o.kind === 'image' ? 2 : o.kind === 'line' ? 0.4 : 1
  const totalWeight = usable.reduce((sum, o) => sum + weightOf(o), 0) || 1
  const available = Math.max(0, size.h - m * 2 - gap * Math.max(0, usable.length - 1))
  const unit = available / totalWeight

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
      y += h + gap
      continue
    }

    if (o.kind === 'barcode') {
      const h = Math.max(6, Math.min(22, unit * weightOf(o)))
      const w = innerW * 0.85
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
      y += h + gap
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
        y += imgH + gap
        continue
      }
      const side = Math.min(24, innerW * 0.4, unit * weightOf(o))
      if (side < 3) continue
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
      y += side + gap
      continue
    }

    const lineH = Math.max(1.8, Math.min(8, unit * weightOf(o)))
    const fontSize = o.fontSize ?? Math.max(1.4, Math.min(4, lineH * 0.62))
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
    y += lineH + gap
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
