/**
 * Crop a region of an image to a PNG data URL.
 * `norm` is 0–1 relative to the displayed image (object-fit: fill).
 */
export async function cropImageNormToDataUrl(
  src: string,
  norm: { x: number; y: number; w: number; h: number },
): Promise<string> {
  const img = await loadImage(src)
  const sx = Math.max(0, Math.floor(norm.x * img.naturalWidth))
  const sy = Math.max(0, Math.floor(norm.y * img.naturalHeight))
  const sw = Math.max(
    1,
    Math.min(Math.floor(norm.w * img.naturalWidth), img.naturalWidth - sx),
  )
  const sh = Math.max(
    1,
    Math.min(Math.floor(norm.h * img.naturalHeight), img.naturalHeight - sy),
  )

  const canvas = document.createElement('canvas')
  canvas.width = sw
  canvas.height = sh
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not crop image')
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
  return canvas.toDataURL('image/png')
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image load failed'))
    img.src = src
  })
}
