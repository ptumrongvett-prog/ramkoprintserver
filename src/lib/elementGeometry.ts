/**
 * Geometry the canvas needs but that has to stay testable outside the DOM:
 * where a text element's glyphs really sit, and what a transformer gesture
 * means in millimetres once Konva's live `scale` is folded back in.
 */

import { isSquareBarcodeSymbology } from './barcode'
import { autoFitFontSize } from './textAutoFit'
import { measureTextBox } from './textMetrics'
import type {
  DateTimeElement,
  LabelElement,
  TextElement,
} from '../types/label'

export type TextLikeElement = TextElement | DateTimeElement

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

/**
 * Stored text boxes are routinely far wider than the words in them (imported
 * titles land at full label width), which made the selection frame and the
 * Transformer span dead space. Measure the glyphs and frame those instead.
 *
 * Auto-fit text keeps its stored box: there the box is the layout contract
 * that decides the font size, so shrinking it would fight the fitter.
 */
export function textGlyphBox(
  el: TextLikeElement,
  display: string,
): TextGlyphBox {
  const style = {
    fontFamily: el.fontFamily,
    bold: el.bold,
    italic: el.italic,
  }
  const fontSize = el.autoFit
    ? autoFitFontSize({
        text: display,
        maxW: el.w,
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
  // Text that wraps already fills the stored width. Only hug when it fits on
  // one run, where dropping the spare width provably cannot reflow anything.
  const tight =
    !el.autoFit && natural.w > 0 && natural.w <= el.w + TIGHT_SLOP_MM

  if (!tight) {
    const w = Math.max(MIN_TEXT_MM, el.w)
    // Thin rows stay grabbable — the old hit box did the same.
    const h = Math.max(MIN_TEXT_MM, el.h, fontSize * 1.2)
    return {
      fontSize,
      glyphX: 0,
      glyphY: 0,
      glyphW: el.w,
      glyphH: el.h,
      frameX: 0,
      frameY: 0,
      frameW: w,
      frameH: h,
      // Wrapping inside the stored width is the layout contract here, so the
      // width stands — but the height must not, or Konva throws away every
      // line past the last one that fits.
      textW: el.w,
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
    const box = textGlyphBox(el, display)
    const patch: Partial<TextElement> = {
      ...base,
      // The handles framed the glyphs, so the stored box collapses onto them
      // and the dead width that made the frame look wrong disappears for good.
      x: t.x + box.glyphX * t.scaleX,
      y: t.y + box.glyphY * t.scaleY,
      w: Math.max(MIN_TEXT_MM, box.glyphW * t.scaleX),
      h: Math.max(MIN_TEXT_MM, box.glyphH * t.scaleY),
    }
    // Auto-fit derives the font from the box, so resizing the box is enough.
    // Everything else needs the font scaled too or the glyphs snap straight
    // back to their old size the moment the live scale is reset.
    //
    // Corner drags keep ratio (scaleX ≈ scaleY) so scaleY is the font factor.
    // Side-edge drags are free: horizontal widen leaves scaleY ≈ 1 (font
    // unchanged, box reflows); vertical edge changes scaleY (and the font).
    if (!el.autoFit) {
      patch.fontSize = Math.max(
        MIN_FONT_MM,
        roundFontMm(el.fontSize * t.scaleY),
      )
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
