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

/**
 * Word-wrap inside the text box (default on). Off = single-line hug for short
 * captions like “DESC :”. Always wrap when the run would overflow the box.
 */
export function textWrapEnabled(el: TextLikeElement): boolean {
  return (el as { wrap?: boolean }).wrap !== false
}

/** Breathing room (mm) between the glyphs and the selection frame. */
export const TEXT_BOX_PAD_MM = 0.5
/** Snapping rounds stored widths, so allow that much slack before wrapping. */
const TIGHT_SLOP_MM = 1
/**
 * Canvas measureText often under-reports vs Konva paint (bold hinting).
 * Treat “fits” only when the run still has this headroom inside the box.
 */
const METRIC_FUDGE = 1.12
/** Keep wrapped lines inside the white stock (mm from right edge). */
const LABEL_EDGE_PAD_MM = 1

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
  /**
   * Label stock width (mm). Caps wrap width so long text breaks before the
   * right edge of the canvas instead of running off the stock.
   */
  labelWidthMm?: number
}

/**
 * One text-layout contract for canvas, Build thumbs, Save preview, and ZPL.
 * Changing label size does not need a per-size fix — everything calls this.
 */
export type LabelTextLayout = {
  fontSize: number
  tight: boolean
  /** Offset of the first glyph from element origin (mm). */
  glyphX: number
  glyphY: number
  /** Lines to paint (single entry when tight). */
  lines: string[]
  /** Wrap / align box width (mm). */
  wrapW: number
  align: 'left' | 'center' | 'right'
}

/** Shared text layout — Build rail, Save preview, print, and canvas agree here. */
export function layoutLabelText(
  el: TextLikeElement,
  display: string,
  opts?: TextGlyphBoxOpts,
): LabelTextLayout {
  const box = textGlyphBox(el, display, opts)
  const align = (el.align || 'left') as 'left' | 'center' | 'right'
  if (box.tight) {
    // Tight is left-only — hard newlines still paint as separate lines.
    return {
      fontSize: box.fontSize,
      tight: true,
      glyphX: box.glyphX,
      glyphY: box.glyphY,
      lines: String(display).split(/\r?\n/),
      wrapW: Math.max(MIN_TEXT_MM, box.glyphW),
      align: 'left',
    }
  }
  const style = {
    fontFamily: el.fontFamily,
    bold: el.bold,
    italic: el.italic,
  }
  const wrapW = Math.max(MIN_TEXT_MM, box.textW ?? el.w)
  // Inflate measure so wrap matches Konva paint (often wider than canvas measure).
  const lines = wrapCanvasText(
    (s) => measureTextBox(s, box.fontSize, style).w * METRIC_FUDGE,
    display,
    wrapW,
  )
  return {
    fontSize: box.fontSize,
    tight: false,
    glyphX: box.glyphX,
    glyphY: box.glyphY,
    lines: lines.length ? lines : [''],
    wrapW,
    align,
  }
}

/**
 * Stored text boxes are routinely far wider than the words in them (imported
 * titles land at full label width), which made the selection frame and the
 * Transformer span dead space. Measure the glyphs and frame those instead.
 *
 * Auto-fit text keeps its stored box: there the box is the layout contract
 * that decides the font size, so shrinking it would fight the fitter.
 *
 * Long text wraps at the narrower of the element box and the remaining
 * space to the label’s right edge (when `labelWidthMm` is provided).
 */
export function textGlyphBox(
  el: TextLikeElement,
  display: string,
  opts?: TextGlyphBoxOpts,
): TextGlyphBox {
  const style = {
    fontFamily: el.fontFamily,
    bold: el.bold,
    italic: el.italic,
  }
  const storedW = Math.max(MIN_TEXT_MM, el.w)
  // Prefer the designed box; never let lines run past the stock edge.
  let boxW = storedW
  const labelW = opts?.labelWidthMm
  if (typeof labelW === 'number' && labelW > 0 && Number.isFinite(el.x)) {
    const room = labelW - el.x - LABEL_EDGE_PAD_MM
    if (Number.isFinite(room)) {
      boxW = Math.max(MIN_TEXT_MM, Math.min(storedW, room))
    }
  }

  const fontSize = el.autoFit
    ? autoFitFontSize({
        text: display,
        maxW: boxW,
        maxH: el.h,
        preferred: el.fontSize,
        minSize: el.minFontSize ?? 1.2,
        bold: el.bold,
        lineHeight: 1,
        // Fit against the glyphs Konva will really paint, not an average
        // advance — the approximation runs narrow and leaves the run
        // overflowing the box it was supposed to have been fitted into.
        measure: (text, size) => measureTextBox(text, size, style).w,
      })
    : el.fontSize
  const natural = measureTextBox(display, fontSize, style)
  const align = (el.align || 'left') as 'left' | 'center' | 'right'
  const wrapOn = textWrapEnabled(el)
  // Hug glyphs only for left-aligned runs that fit. Center / right need the
  // full box width so each line can sit in the middle (or on the right).
  const fitsInBox =
    natural.w > 0 && natural.w * METRIC_FUDGE <= boxW + TIGHT_SLOP_MM
  // Unlimited-width paint only when wrap is explicitly off — otherwise Konva
  // draws past the cell (PART DESC overflowing the divider).
  const tight =
    !wrapOn &&
    !el.autoFit &&
    align === 'left' &&
    fitsInBox

  if (tight) {
    // Left + wrap off + fits: hug glyphs (selection chrome, no dead width).
    const pad = TEXT_BOX_PAD_MM
    return {
      fontSize,
      glyphX: 0,
      glyphY: 0,
      glyphW: natural.w,
      glyphH: natural.h,
      frameX: -pad,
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

  // Wrap on + short left text: keep a tight selection frame, but always give
  // Konva a max width so a metric miss cannot spill past the box.
  if (wrapOn && !el.autoFit && align === 'left' && fitsInBox) {
    const pad = TEXT_BOX_PAD_MM
    const w = Math.max(MIN_TEXT_MM, boxW)
    return {
      fontSize,
      glyphX: 0,
      glyphY: 0,
      glyphW: natural.w,
      glyphH: natural.h,
      frameX: -pad,
      frameY: -pad,
      frameW: natural.w + pad * 2,
      frameH: natural.h + pad * 2,
      textW: w,
      textH: undefined,
      tight: false,
    }
  }

  const lines = wrapCanvasText(
    (s) => measureTextBox(s, fontSize, style).w * METRIC_FUDGE,
    display,
    boxW,
  )
  const lineCount = Math.max(1, lines.length)
  const wrappedH = lineCount * fontSize
  const w = Math.max(MIN_TEXT_MM, boxW)
  const h = Math.max(MIN_TEXT_MM, el.h, wrappedH, fontSize * 1.2)
  // Center short runs vertically inside the designed box (INPUT WORDS).
  const glyphY =
    el.autoFit || align === 'center'
      ? Math.max(0, (Math.max(MIN_TEXT_MM, el.h) - wrappedH) / 2)
      : 0
  return {
    fontSize,
    glyphX: 0,
    glyphY,
    glyphW: w,
    glyphH: h,
    frameX: 0,
    frameY: 0,
    frameW: w,
    frameH: Math.max(MIN_TEXT_MM, el.h),
    // Wrapping inside the box — height must stay unset on the Konva node
    // or overflowing lines are deleted.
    textW: w,
    textH: undefined,
    tight: false,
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
