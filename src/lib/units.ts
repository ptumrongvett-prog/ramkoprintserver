/** Screen zoom: how many CSS pixels represent 1 mm on the design canvas. */
export const SCREEN_PX_PER_MM = 4

export function mmToPx(mm: number, pxPerMm = SCREEN_PX_PER_MM): number {
  return mm * pxPerMm
}

export function pxToMm(px: number, pxPerMm = SCREEN_PX_PER_MM): number {
  return px / pxPerMm
}

/** Convert millimeters to dots at a given DPI (print/export). */
export function mmToDots(mm: number, dpi: number): number {
  return (mm / 25.4) * dpi
}
