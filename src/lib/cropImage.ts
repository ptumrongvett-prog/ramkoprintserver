/** Rect in 0–1 units of the displayed image (object-fit: fill). */
export type NormRect = { x: number; y: number; w: number; h: number }
/** Rect in label millimetres. */
export type MmBox = { x: number; y: number; w: number; h: number }
/** Rect in source bitmap pixels. */
export type PixelRect = { sx: number; sy: number; sw: number; sh: number }

/** Drags smaller than this on either axis are treated as a cancelled crop. */
export const MIN_CROP_MM = 0.5

/**
 * Clamp the box the user dragged to the photo it was drawn on, and express it
 * in 0–1 image units. Images are stretched to fill their mm box, so this is a
 * plain linear map. Returns null when the drag is too small to be a crop.
 */
export function photoCropRect(
  box: MmBox,
  drawn: MmBox,
): { rect: MmBox; norm: NormRect } | null {
  if (!(box.w > 0) || !(box.h > 0)) return null
  const x0 = clamp(drawn.x, box.x, box.x + box.w)
  const y0 = clamp(drawn.y, box.y, box.y + box.h)
  const x1 = clamp(drawn.x + drawn.w, box.x, box.x + box.w)
  const y1 = clamp(drawn.y + drawn.h, box.y, box.y + box.h)
  const rect: MmBox = {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    w: Math.abs(x1 - x0),
    h: Math.abs(y1 - y0),
  }
  if (rect.w < MIN_CROP_MM || rect.h < MIN_CROP_MM) return null
  return {
    rect,
    norm: {
      x: (rect.x - box.x) / box.w,
      y: (rect.y - box.y) / box.h,
      w: rect.w / box.w,
      h: rect.h / box.h,
    },
  }
}

/** Map a 0–1 rect on the stretched image to whole source pixels, clamped. */
export function normRectToSourcePixels(
  naturalW: number,
  naturalH: number,
  norm: NormRect,
): PixelRect {
  const iw = Math.max(1, Math.floor(naturalW) || 1)
  const ih = Math.max(1, Math.floor(naturalH) || 1)
  const left = Math.round(clamp01(norm.x) * iw)
  const top = Math.round(clamp01(norm.y) * ih)
  const right = Math.round(clamp01(norm.x + norm.w) * iw)
  const bottom = Math.round(clamp01(norm.y + norm.h) * ih)
  const sx = Math.min(Math.min(left, right), iw - 1)
  const sy = Math.min(Math.min(top, bottom), ih - 1)
  return {
    sx,
    sy,
    sw: Math.max(1, Math.min(Math.abs(right - left), iw - sx)),
    sh: Math.max(1, Math.min(Math.abs(bottom - top), ih - sy)),
  }
}

/**
 * Crop a region of an image to a data URL, keeping the source's own format so
 * a photo does not grow when it is re-encoded.
 */
export async function cropImageNormToDataUrl(
  src: string,
  norm: NormRect,
): Promise<string> {
  const img = await loadImage(src)
  return cropToDataUrl(img, sourceRect(img, norm), encodingFor(src))
}

/**
 * Cut a region out of an image: returns the cropped region plus the original
 * with that same region erased. Both use one decode and one pixel rect, so the
 * crop and the hole always line up.
 */
export async function cutImageRegion(
  src: string,
  norm: NormRect,
  /** Colour painted over the hole; `null` leaves it transparent. */
  fill: string | null = '#ffffff',
): Promise<{ crop: string; remainder: string }> {
  const img = await loadImage(src)
  const rect = sourceRect(img, norm)
  // A transparent hole needs PNG; otherwise keep the source format so a big
  // JPEG photo does not turn into a many-megabyte PNG inside the template.
  const enc = encodingFor(src)
  return {
    crop: cropToDataUrl(img, rect, enc),
    remainder: eraseToDataUrl(img, rect, fill, fill ? enc : PNG),
  }
}

type Encoding = { type: string; quality?: number }

const PNG: Encoding = { type: 'image/png' }

function encodingFor(src: string): Encoding {
  const match = /^data:(image\/(?:jpeg|jpg|webp))[;,]/i.exec(src)
  if (!match) return PNG
  const type = match[1].toLowerCase().replace('image/jpg', 'image/jpeg')
  return { type, quality: 0.92 }
}

function sourceRect(img: HTMLImageElement, norm: NormRect): PixelRect {
  return normRectToSourcePixels(img.naturalWidth, img.naturalHeight, norm)
}

function cropToDataUrl(
  img: HTMLImageElement,
  r: PixelRect,
  enc: Encoding,
): string {
  const canvas = document.createElement('canvas')
  canvas.width = r.sw
  canvas.height = r.sh
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not crop image')
  ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, r.sw, r.sh)
  return canvas.toDataURL(enc.type, enc.quality)
}

function eraseToDataUrl(
  img: HTMLImageElement,
  r: PixelRect,
  fill: string | null,
  enc: Encoding,
): string {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, img.naturalWidth)
  canvas.height = Math.max(1, img.naturalHeight)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not edit image')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  if (fill) {
    ctx.fillStyle = fill
    ctx.fillRect(r.sx, r.sy, r.sw, r.sh)
  } else {
    ctx.clearRect(r.sx, r.sy, r.sw, r.sh)
  }
  return canvas.toDataURL(enc.type, enc.quality)
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo
  return Math.min(Math.max(v, lo), hi)
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.min(1, Math.max(0, v))
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image load failed'))
    img.src = src
  })
}
