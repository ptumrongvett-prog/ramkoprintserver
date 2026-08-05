/**
 * Geometry the canvas needs but that has to stay testable outside the DOM:
 * where a text element's glyphs really sit, and what a transformer gesture
 * means in millimetres once Konva's live `scale` is folded back in.
 */

import { isSquareBarcodeSymbology } from './barcode'
import { autoFitFontSize } from './textAutoFit'
import { measureTextBox } from './textMetrics'
import { wrapCanvasText } from './wrapText'
import type {
  DateTimeElement,
  LabelElement,
  TextElement,
} from '../types/label'

export type TextLikeElement = TextElement | DateTimeElement

/** Text always wraps inside its box width (overflow prevention). */
export function textWrapEnabled(_el: TextLikeElement): boolean {
  return true
}

/** Breathing room (mm) between the glyphs and the selection frame. */
export const TEXT_BOX_PAD_MM = 0.5
/** Snapping rounds stored widths, so allow that much slack before wrapping. */
const TIGHT_SLOP_MM = 1

/** Floors (mm) so a resize can never collapse an element out of existence. */
export const MIN_TEXT_MM = 0.8
export const MIN_FONT_MM = 0.8
export const MIN_LINE_MM = 1
export const MIN_BOX_MM = 2
export const MIN_MEDIA_MM = 4

/**
 * Font sizes in the Inspector use step 0.1mm — bake the same precision into
 * the document so a transform never leaves IEEE float noise in Size (mm).
 */
export function roundFontMm(n: number): number {
  return Math.round(n * 10) / 10
}

/**
 * Where the glyphs land inside a text element's stored box, plus the frame
 * that selection chrome and the Transformer should use.
 *
 * All offsets are relative to the element origin. The glyph rect is what a
 * resize writes back to the document; the frame is only ever drawn, so the
 * padding can never nudge the text away from where it prints.
 */
export type TextGlyphBox = {
  /** Painted size (mm), auto-fit resolved. */
  fontSize: number
  /** Exact glyph rect (mm). */
  glyphX: number
  glyphY: number
  glyphW: number
  glyphH: number
  /** Selection frame (mm) — the glyph rect with a little air around it. */
  frameX: number
  frameY: number
  frameW: number
  frameH: number
  /**
   * Width for the Konva Text node, or undefined to let it auto-size.
   *
   * Konva treats a fixed width as a hard limit: whatever does not fit is
   * dropped on the floor, silently and without an ellipsis. Only ever set
   * this where wrapping inside the stored box is the intended layout.
   */
  textW?: number
  /**
   * Height for the Konva Text node. Always undefined — a fixed height makes
   * Konva delete whole overflowing lines instead of letting them show.
   */
  textH?: number
  /** True once the frame hugs the glyphs instead of the stored box. */
  tight: boolean
}

export type TextGlyphBoxOpts = {
  /** @deprecated Unused — wrap uses the element box width, not the label edge. */
  labelWidthMm?: number
}

/**
 * Stored text boxes are routinely far wider than the words in them (imported
 * titles land at full label width), which made the selection frame and the
 * Transformer span dead space. Measure the glyphs and frame those instead.
 *
 * Auto-fit text keeps its stored box: there the box is the layout contract
 * that decides the font size, so shrinking it would fight the fitter.
 *
 * With wrap on (default), long text breaks inside the element’s box width.
 */
export function textGlyphBox(
  el: TextLikeElement,
  display: string,
  _opts?: TextGlyphBoxOpts,
): TextGlyphBox {
  const style = {
    fontFamily: el.fontFamily,
    bold: el.bold,
    italic: el.italic,
  }
  // Wrap against the element's own box width (not the label edge).
  // Objects may sit past the stock; text still wraps inside its frame.
  const boxW = Math.max(MIN_TEXT_MM, el.w)

  const fontSize = el.autoFit
    ? autoFitFontSize({
        text: display,
        maxW: boxW,
        maxH: el.h,
        preferred: el.fontSize,
        minSize: el.minFontSize ?? 1.2,
        bold: el.bold,
        // Fit against the glyphs Konva will really paint, not an average
        // advance — the approximation runs narrow and leaves the run
        // overflowing the box it was supposed to have been fitted into.
        measure: (text, size) => measureTextBox(text, size, style).w,
      })
    : el.fontSize
  const natural = measureTextBox(display, fontSize, style)
  // Hug glyphs when the run fits the box; longer text auto-wraps.
  const tight =
    !el.autoFit &&
    natural.w > 0 &&
    natural.w <= boxW + TIGHT_SLOP_MM

  if (!tight) {
    const lines = wrapCanvasText(
      (s) => measureTextBox(s, fontSize, style).w,
      display,
      boxW,
    )
    const lineCount = Math.max(1, lines.length)
    const wrappedH = lineCount * fontSize
    const w = Math.max(MIN_TEXT_MM, boxW)
    const h = Math.max(MIN_TEXT_MM, el.h, wrappedH, fontSize * 1.2)
    return {
      fontSize,
      glyphX: 0,
      glyphY: 0,
      glyphW: w,
      glyphH: h,
      frameX: 0,
      frameY: 0,
      frameW: w,
      frameH: h,
      // Wrapping inside the box — height must stay unset on the Konva node
      // or overflowing lines are deleted.
      textW: w,
      textH: undefined,
      tight: false,
    }
  }

  // Konva paints the run at the alignment offset inside the stored box, so
  // anchor the glyph rect there and leave the text exactly where it prints.
  const slack = Math.max(0, el.w - natural.w)
  const glyphX =
    el.align === 'center' ? slack / 2 : el.align === 'right' ? slack : 0
  const pad = TEXT_BOX_PAD_MM
  return {
    fontSize,
    glyphX,
    glyphY: 0,
    glyphW: natural.w,
    glyphH: natural.h,
    frameX: glyphX - pad,
    frameY: -pad,
    frameW: natural.w + pad * 2,
    frameH: natural.h + pad * 2,
    // The run is painted as one unbroken line, so Konva needs no width at
    // all. Handing it our own measurement instead would make every glyph
    // past the first rounding disagreement disappear.
    textW: undefined,
    tight: true,
  }
}

export type TransformResult = {
  /** Node position after the gesture, mm. */
  x: number
  y: number
  scaleX: number
  scaleY: number
  rotation: number
}

/**
 * Millimetre geometry for one element after a transformer gesture.
 * `display` is the resolved text for text-like elements, ignored otherwise.
 */
export function geometryAfterScale(
  el: LabelElement,
  display: string,
  t: TransformResult,
): Partial<LabelElement> {
  const base = { x: t.x, y: t.y, rotation: t.rotation }

  if (el.type === 'line') {
    // Lines are 1D — height is just stroke width, so only length scales.
    return { ...base, w: Math.max(MIN_LINE_MM, el.w * t.scaleX) }
  }

  if (el.type === 'text' || el.type === 'datetime') {
    // Keep the designed box. Collapsing onto glyphs used to rewrite x/w on
    // every transform and then FS01 sync “fit” shifted neighbors permanently.
    const sx = Math.abs(t.scaleX - 1) < 0.02 ? 1 : t.scaleX
    const sy = Math.abs(t.scaleY - 1) < 0.05 ? 1 : t.scaleY
    const horizontalOnly = sx !== 1 && Math.abs(sy - 1) < 0.05
    const patch: Partial<TextElement> = {
      ...base,
      x: t.x,
      y: t.y,
      w: Math.max(MIN_TEXT_MM, el.w * sx),
      h: Math.max(MIN_TEXT_MM, el.h * sy),
    }
    if (!el.autoFit && !horizontalOnly && sy !== 1) {
      patch.fontSize = Math.max(
        MIN_FONT_MM,
        roundFontMm(el.fontSize * sy),
      )
    }
    const nextFont = Number(patch.fontSize ?? el.fontSize)
    if (typeof patch.h === 'number' && patch.h < nextFont * 1.15) {
      patch.h = roundFontMm(nextFont * 1.2)
    }
    return patch as Partial<LabelElement>
  }

  const min =
    el.type === 'barcode' || el.type === 'image' ? MIN_MEDIA_MM : MIN_BOX_MM
  let w = Math.max(min, el.w * t.scaleX)
  let h = Math.max(min, el.h * t.scaleY)
  if (el.type === 'barcode' && isSquareBarcodeSymbology(el.symbology)) {
    const side = Math.max(w, h)
    w = side
    h = side
  }
  return { ...base, w, h }
}
