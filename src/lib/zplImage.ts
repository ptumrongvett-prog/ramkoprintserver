import type { ImageElement } from '../types/label'
import { mmToDots } from './units'

/**
 * Encode a data-URL / URL image as ZPL ^GFA graphic field (1-bit, hex).
 * Returns empty string if the image can't be loaded.
 */
export async function imageElementToZpl(
  el: ImageElement,
  dpi: number,
): Promise<string> {
  if (!el.src) return ''

  const x = Math.round(mmToDots(el.x, dpi))
  const y = Math.round(mmToDots(el.y, dpi))
  const w = Math.max(1, Math.round(mmToDots(el.w, dpi)))
  const h = Math.max(1, Math.round(mmToDots(el.h, dpi)))

  try {
    const img = await loadImage(el.src)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return placeholder(x, y)

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)

    const { data } = ctx.getImageData(0, 0, w, h)
    const bytesPerRow = Math.ceil(w / 8)
    const total = bytesPerRow * h
    const bytes = new Uint8Array(total)

    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4
        const r = data[i]
        const g = data[i + 1]
        const b = data[i + 2]
        const a = data[i + 3]
        // ZPL: bit 1 = black. Threshold with alpha.
        const lum = (r * 299 + g * 587 + b * 114) / 1000
        const black = a > 128 && lum < 160
        if (black) {
          const byteIndex = row * bytesPerRow + (col >> 3)
          bytes[byteIndex] |= 0x80 >> (col & 7)
        }
      }
    }

    let hex = ''
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).toUpperCase().padStart(2, '0')
    }

    return `^FO${x},${y}^GFA,${total},${total},${bytesPerRow},${hex}^FS`
  } catch {
    return placeholder(x, y)
  }
}

function placeholder(x: number, y: number): string {
  return `^FO${x},${y}^A0N,18,10^FD[IMG]^FS`
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image load failed'))
    img.src = src
  })
}
