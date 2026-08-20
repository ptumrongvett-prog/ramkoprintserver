import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  Stage,
  Layer,
  Rect,
  Text,
  Line,
  Group,
  Image as KonvaImage,
  Transformer,
} from 'react-konva'
import type Konva from 'konva'
import type {
  DataRow,
  ImageElement,
  LabelDocument,
  LabelElement,
} from '../types/label'
import { snapPatch } from '../lib/align'
import { resolveDateTime } from '../lib/datetime'
import { isElementVisibleOnCanvas } from '../lib/intelligent'
import { geometryAfterScale, layoutLabelText, textGlyphBox, type TextLikeElement } from '../lib/elementGeometry'
import { mmToPx, SCREEN_PX_PER_MM } from '../lib/units'
import { resolveBarcodePayload, resolveElementPlainContent, resolveTemplate } from '../lib/resolve'
import { tokenColor } from '../lib/theme'
import { isSquareBarcodeSymbology } from '../lib/barcode'
import { MIN_CROP_MM } from '../lib/cropImage'
import { BarcodeImage } from './BarcodeImage'

/** Minimum empty margin around the white stock so off-label objects stay clickable. */
const STAGE_MARGIN_MM = 6
/** Screen pixels before a click becomes a marquee (keeps click-to-deselect crisp). */
const MARQUEE_MIN_PX = 4
const MARQUEE_HINT_KEY = 'ramko-marquee-hint-seen'
/** Clear red outline on every grabbed/selected element (single or multi). */
const SELECTION_STROKE = '#E11D48'
/** Absolute stage px below which a resize is treated as a collapse. */
const MIN_BOX_PX = 6

/** Label outline box — must not steal clicks from barcodes/text on top. */
function isFullBleedBorder(el: LabelElement, doc: LabelDocument): boolean {
  if (el.type !== 'rect') return false
  const tol = 0.5
  return (
    Math.abs(el.x) <= tol &&
    Math.abs(el.y) <= tol &&
    Math.abs(el.w - doc.size.w) <= tol &&
    Math.abs(el.h - doc.size.h) <= tol
  )
}

function renderOrder(elements: LabelElement[], doc: LabelDocument): LabelElement[] {
  const back: LabelElement[] = []
  const front: LabelElement[] = []
  for (const el of elements) {
    if (isFullBleedBorder(el, doc)) back.push(el)
    else front.push(el)
  }
  return [...back, ...front]
}

function pointHitsElement(
  el: LabelElement,
  doc: LabelDocument,
  xMm: number,
  yMm: number,
): boolean {
  if (el.type === 'line') {
    const pad = Math.max(1.5, (el.strokeWidth ?? 0.4) * 2)
    const x0 = el.x
    const x1 = el.x + el.w
    const y0 = el.y - pad
    const y1 = el.y + pad
    return (
      xMm >= Math.min(x0, x1) &&
      xMm <= Math.max(x0, x1) &&
      yMm >= y0 &&
      yMm <= y1
    )
  }
  // Full-bleed outline: only the stroke ring (so empty label keeps Add menu).
  if (isFullBleedBorder(el, doc) && el.type === 'rect') {
    const sw = Math.max(2, (el.strokeWidth ?? 0.3) * 4)
    const inOuter =
      xMm >= el.x &&
      xMm <= el.x + el.w &&
      yMm >= el.y &&
      yMm <= el.y + el.h
    const inInner =
      xMm >= el.x + sw &&
      xMm <= el.x + el.w - sw &&
      yMm >= el.y + sw &&
      yMm <= el.y + el.h - sw
    return inOuter && !inInner
  }
  return (
    xMm >= el.x &&
    xMm <= el.x + el.w &&
    yMm >= el.y &&
    yMm <= el.y + el.h
  )
}

function elementAabb(
  el: LabelElement,
): { x0: number; y0: number; x1: number; y1: number } {
  if (el.type === 'line') {
    const pad = Math.max(1.5, (el.strokeWidth ?? 0.4) * 2)
    return {
      x0: Math.min(el.x, el.x + el.w),
      x1: Math.max(el.x, el.x + el.w),
      y0: el.y - pad,
      y1: el.y + pad,
    }
  }
  return {
    x0: el.x,
    y0: el.y,
    x1: el.x + el.w,
    y1: el.y + el.h,
  }
}

/** Grow stage padding so every object (including past the stock edge) stays visible. */
function computeStagePadsMm(doc: LabelDocument): {
  left: number
  top: number
  right: number
  bottom: number
} {
  let minX = 0
  let minY = 0
  let maxX = doc.size.w
  let maxY = doc.size.h
  for (const el of doc.elements) {
    const b = elementAabb(el)
    minX = Math.min(minX, b.x0)
    minY = Math.min(minY, b.y0)
    maxX = Math.max(maxX, b.x1)
    maxY = Math.max(maxY, b.y1)
  }
  return {
    left: Math.max(STAGE_MARGIN_MM, STAGE_MARGIN_MM - minX),
    top: Math.max(STAGE_MARGIN_MM, STAGE_MARGIN_MM - minY),
    right: Math.max(STAGE_MARGIN_MM, maxX - doc.size.w + STAGE_MARGIN_MM),
    bottom: Math.max(STAGE_MARGIN_MM, maxY - doc.size.h + STAGE_MARGIN_MM),
  }
}

function aabbIntersectsBox(
  a: { x0: number; y0: number; x1: number; y1: number },
  b: { x0: number; y0: number; x1: number; y1: number },
): boolean {
  return !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1)
}

/** Topmost element under cursor (front first). Includes full-bleed box edges. */
function hitTestElement(
  elements: LabelElement[],
  doc: LabelDocument,
  xMm: number,
  yMm: number,
): string | null {
  const ordered = renderOrder(elements, doc)
  for (let i = ordered.length - 1; i >= 0; i--) {
    const el = ordered[i]!
    if (pointHitsElement(el, doc, xMm, yMm)) return el.id
  }
  return null
}

/** Elements whose primary content is a `value` string (editable inline). */
type ValueElement = Extract<LabelElement, { value: string }>

/**
 * Floating editor anchored directly on top of the selected text / barcode / QR.
 * Auto-focuses so you can immediately type or paste; updates live.
 */
function InlineEditor({
  element,
  previewData,
  doc,
  z,
  stageW,
  stageH,
  padLeftPx,
  padTopPx,
  onChange,
  onChangeType,
  onDelete,
}: {
  element: ValueElement
  previewData: DataRow
  doc: LabelDocument
  z: number
  stageW: number
  stageH: number
  padLeftPx: number
  padTopPx: number
  onChange: (patch: Partial<LabelElement>) => void
  onChangeType?: () => void
  onDelete?: () => void
}) {
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)

  useEffect(() => {
    const node = inputRef.current
    if (!node) return
    node.focus()
    const len = node.value.length
    try {
      node.setSelectionRange(len, len)
    } catch {
      /* number/color inputs don't support selection */
    }
  }, [element.id])

  const isBarcode = element.type === 'barcode'
  const width = Math.min(Math.max(210, mmToPx(element.w) * z), stageW)
  const elLeft = (padLeftPx + mmToPx(element.x)) * z
  const elTop = (padTopPx + mmToPx(element.y)) * z
  const elBottom = (padTopPx + mmToPx(element.y + element.h)) * z
  const editorH = isBarcode ? 96 : 108
  let top = elBottom + 8
  if (top + editorH > stageH) top = Math.max(4, elTop - editorH - 8)
  let left = elLeft
  if (left + width > stageW) left = Math.max(0, stageW - width)

  const encoded = isBarcode
    ? resolveBarcodePayload(
        element.value,
        previewData,
        doc,
        (element as { symbology: string }).symbology,
      )
    : resolveElementPlainContent(element, previewData)
  const hasTokens =
    element.value.includes('{{') || element.value.includes('[')

  return (
    <div
      className="inline-editor"
      data-ramko-canvas-edit="1"
      style={{ left, top, width }}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="inline-editor-head">
        <span className="inline-editor-label">
          {isBarcode ? 'Barcode / QR data' : 'Text'}
        </span>
        <div className="inline-editor-actions">
          {isBarcode && onChangeType && (
            <button
              type="button"
              className="inline-editor-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onChangeType}
            >
              Type…
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              className="inline-editor-btn inline-editor-btn-danger"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onDelete}
              title="Delete this object (Delete key)"
            >
              Delete
            </button>
          )}
        </div>
      </div>
      {element.type === 'text' ? (
        <textarea
          ref={inputRef}
          className="inline-editor-input"
          data-ramko-canvas-edit="1"
          rows={2}
          value={element.value}
          placeholder="Type or paste text"
          onChange={(e) => onChange({ value: e.target.value })}
        />
      ) : (
        <input
          ref={inputRef}
          className="inline-editor-input"
          data-ramko-canvas-edit="1"
          value={element.value}
          placeholder="Type or paste data"
          onChange={(e) => onChange({ value: e.target.value })}
        />
      )}
      {isBarcode && hasTokens && (
        <div className="inline-editor-preview" title="Encoded value">
          Encodes: {encoded || '—'}
        </div>
      )}
    </div>
  )
}

type Props = {
  doc: LabelDocument
  previewData: DataRow
  selectedIds: string[]
  snapMm?: number
  showGrid?: boolean
  showRulers?: boolean
  /** 0.5–4.0 (50%–400%). Omit or `null` = fit label to the canvas area. */
  zoom?: number | null
  /** Current zoom after fit (for toolbar when zoom is auto). */
  onEffectiveZoom?: (z: number) => void
  /** When false, objects are not draggable. Always true in the designer. */
  editable?: boolean
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void
  /** Drag on empty canvas — select all elements intersecting the box (Shift = additive toggle). */
  onMarqueeSelect?: (ids: string[], opts?: { additive?: boolean }) => void
  /** Click (not drag) on text/barcode — focus Inspector value field. */
  onEditFocus?: (id: string) => void
  onUpdateElement: (id: string, patch: Partial<LabelElement>) => void
  /** Batch update (multi-drag). */
  onUpdateElements?: (
    patches: { id: string; patch: Partial<LabelElement> }[],
  ) => void
  /** Double-click to open type-specific editor (barcode picker, etc.). */
  onActivate?: (id: string) => void
  /** Right-click on empty canvas or an element (cabinet-style place-here). */
  onCanvasMenu?: (info: {
    clientX: number
    clientY: number
    xMm: number
    yMm: number
    elementId: string | null
  }) => void
  /** Delete the current canvas selection (inline editor Delete button). */
  onDeleteSelected?: () => void
  /** Status bar messages (marquee hint, etc.). */
  onStatus?: (msg: string) => void
  /**
   * Crop / Cut photo / Copy photo: drag a rectangle on the target image.
   * `crop` replaces the photo in place; cut/copy put the region on the clipboard.
   */
  photoCrop?: { mode: 'crop' | 'cut' | 'copy'; elementId: string } | null
  onPhotoCrop?: (info: {
    elementId: string
    mode: 'crop' | 'cut' | 'copy'
    /** Crop rectangle in label mm (clamped to the image). */
    rectMm: { x: number; y: number; w: number; h: number }
  }) => void
  onCancelPhotoCrop?: () => void
}

function useHtmlImage(src: string) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  useEffect(() => {
    if (!src) {
      setImage(null)
      return
    }
    const img = new window.Image()
    img.onload = () => setImage(img)
    img.onerror = () => setImage(null)
    img.src = src
  }, [src])
  return image
}

function textFontStyle(bold?: boolean, italic?: boolean): string {
  if (bold && italic) return 'italic bold'
  if (bold) return 'bold'
  if (italic) return 'italic'
  return 'normal'
}

/**
 * Text/datetime — free drag without React yanking x/y back to a stale prop.
 * Idle: props track the document. Dragging: props freeze on the live node.
 */
function DraggableTextNode({
  el,
  display,
  selected,
  opacity,
  draggable,
  selectionStrokeWidth,
  labelWidthMm,
  onMouseDown,
  onTap,
  onDblClick,
  onContextMenu,
  onDragStart,
  onDragMove,
  onDragEnd,
}: {
  el: TextLikeElement
  display: string
  selected: boolean
  opacity: number
  draggable: boolean
  selectionStrokeWidth: number
  labelWidthMm: number
  onMouseDown: (e: Konva.KonvaEventObject<MouseEvent | Event>) => void
  onTap: () => void
  onDblClick: () => void
  onContextMenu: (e: Konva.KonvaEventObject<PointerEvent>) => void
  onDragStart: (e: Konva.KonvaEventObject<DragEvent>) => void
  onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => void
  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => void
}) {
  const groupRef = useRef<Konva.Group>(null)
  const dragging = useRef(false)
  const posRef = useRef({ x: mmToPx(el.x), y: mmToPx(el.y) })
  if (!dragging.current) {
    posRef.current = { x: mmToPx(el.x), y: mmToPx(el.y) }
  }

  useLayoutEffect(() => {
    const node = groupRef.current
    if (!node) return
    const docX = mmToPx(el.x)
    const docY = mmToPx(el.y)
    if (dragging.current) {
      // Hold free-drag until the document catches the drop position.
      if (
        Math.abs(node.x() - docX) < 0.5 &&
        Math.abs(node.y() - docY) < 0.5
      ) {
        dragging.current = false
        posRef.current = { x: docX, y: docY }
      }
      return
    }
    posRef.current = { x: docX, y: docY }
    node.position({ x: docX, y: docY })
  }, [el.x, el.y, el.rotation])

  const box = textGlyphBox(el, display, { labelWidthMm })
  const layout = layoutLabelText(el, display, { labelWidthMm })

  return (
    <Group
      ref={groupRef}
      id={el.id}
      x={posRef.current.x}
      y={posRef.current.y}
      rotation={el.rotation || 0}
      opacity={opacity}
      draggable={draggable}
      dragDistance={2}
      onMouseDown={onMouseDown}
      onTap={onTap}
      onDragStart={(e) => {
        e.cancelBubble = true
        dragging.current = true
        onDragStart(e)
      }}
      onDragMove={(e) => {
        e.cancelBubble = true
        posRef.current = { x: e.target.x(), y: e.target.y() }
        onDragMove(e)
      }}
      onDblClick={onDblClick}
      onContextMenu={onContextMenu}
      onDragEnd={(e) => {
        e.cancelBubble = true
        posRef.current = { x: e.target.x(), y: e.target.y() }
        // Keep dragging=true until useLayoutEffect sees matching el.x/el.y.
        onDragEnd(e)
      }}
    >
      <Rect
        x={mmToPx(box.frameX)}
        y={mmToPx(box.frameY)}
        width={mmToPx(box.frameW)}
        height={mmToPx(box.frameH)}
        fill="rgba(0,0,0,0.001)"
        stroke={selected ? SELECTION_STROKE : undefined}
        strokeWidth={selected ? selectionStrokeWidth : 0}
      />
      <Text
        x={mmToPx(layout.glyphX)}
        y={mmToPx(layout.glyphY)}
        width={layout.tight ? undefined : mmToPx(layout.wrapW)}
        wrap="none"
        lineHeight={1}
        text={layout.lines.join('\n')}
        fontSize={mmToPx(layout.fontSize)}
        fontFamily={el.fontFamily}
        fontStyle={textFontStyle(el.bold, el.italic)}
        textDecoration={el.underline ? 'underline' : ''}
        fill={el.color || '#0B1F1A'}
        align={layout.align}
        listening={false}
      />
    </Group>
  )
}

function ImageNode({
  element,
  selected,
  opacity = 1,
  snapMm,
  selectionStrokeWidth = 1.5,
  draggable = true,
  cropActive = false,
  x,
  y,
  onSelect,
  onChange,
  onContextMenu,
  onDragStartExtra,
  onDragMoveExtra,
  onDragEndPos,
}: {
  element: ImageElement
  selected: boolean
  opacity?: number
  snapMm: number
  selectionStrokeWidth?: number
  draggable?: boolean
  /** When true, drag draws a crop square instead of moving the image. */
  cropActive?: boolean
  /** Screen px — may be live drag coords from the parent. */
  x: number
  y: number
  onSelect: (additive?: boolean) => void
  onChange: (patch: Partial<ImageElement>) => void
  onContextMenu?: (e: Konva.KonvaEventObject<PointerEvent>) => void
  onDragStartExtra?: () => void
  onDragMoveExtra?: (e: Konva.KonvaEventObject<DragEvent>) => void
  onDragEndPos?: (e: Konva.KonvaEventObject<DragEvent>) => void
}) {
  const image = useHtmlImage(element.src)
  return (
    <KonvaImage
      id={element.id}
      image={image ?? undefined}
      x={x}
      y={y}
      width={mmToPx(element.w)}
      height={mmToPx(element.h)}
      rotation={element.rotation || 0}
      opacity={opacity}
      draggable={draggable && !cropActive}
      stroke={
        cropActive
          ? SELECTION_STROKE
          : selected
            ? SELECTION_STROKE
            : element.src
              ? undefined
              : tokenColor('--color-text-muted', '#9A9A9A')
      }
      strokeWidth={
        cropActive || selected ? selectionStrokeWidth : element.src ? 0 : 1.5
      }
      dash={cropActive ? [8, 5] : element.src ? undefined : [6, 4]}
      onMouseDown={(e) => {
        // Crop mode is captured by the stage container before Konva dispatches
        // to a shape. Do not select or move the image during that gesture.
        if (cropActive) return
        e.cancelBubble = true
        onSelect(e.evt.shiftKey)
      }}
      onMouseEnter={(e) => {
        if (!cropActive) return
        const c = e.target.getStage()?.container()
        if (c) c.style.cursor = 'crosshair'
      }}
      onMouseLeave={(e) => {
        if (!cropActive) return
        const c = e.target.getStage()?.container()
        if (c) c.style.cursor = ''
      }}
      onTap={() => {
        if (cropActive) return
        onSelect(false)
      }}
      onDragStart={(e) => {
        e.cancelBubble = true
        onDragStartExtra?.()
      }}
      onDragMove={(e) => {
        e.cancelBubble = true
        onDragMoveExtra?.(e)
      }}
      onContextMenu={(e) => {
        e.evt.preventDefault()
        e.cancelBubble = true
        onContextMenu?.(e)
      }}
      onDragEnd={(e) => {
        e.cancelBubble = true
        if (onDragEndPos) {
          onDragEndPos(e)
          return
        }
        onChange(
          snapPatch(
            {
              x: e.target.x() / SCREEN_PX_PER_MM,
              y: e.target.y() / SCREEN_PX_PER_MM,
            },
            snapMm,
          ),
        )
      }}
    />
  )
}

function GridLines({
  widthMm,
  heightMm,
  stepMm,
}: {
  widthMm: number
  heightMm: number
  stepMm: number
}) {
  const lines: ReactNode[] = []
  const stroke = tokenColor('--color-border', 'rgba(0,0,0,0.08)')
  for (let x = stepMm; x < widthMm; x += stepMm) {
    const px = mmToPx(x)
    lines.push(
      <Line
        key={`vx-${x}`}
        points={[px, 0, px, mmToPx(heightMm)]}
        stroke={stroke}
        strokeWidth={1}
        listening={false}
      />,
    )
  }
  for (let y = stepMm; y < heightMm; y += stepMm) {
    const py = mmToPx(y)
    lines.push(
      <Line
        key={`hy-${y}`}
        points={[0, py, mmToPx(widthMm), py]}
        stroke={stroke}
        strokeWidth={1}
        listening={false}
      />,
    )
  }
  return <>{lines}</>
}

function MmRulers({
  widthMm,
  heightMm,
  zoom,
  padLeftPx,
  padTopPx,
  padRightPx,
  padBottomPx,
}: {
  widthMm: number
  heightMm: number
  zoom: number
  padLeftPx: number
  padTopPx: number
  padRightPx: number
  padBottomPx: number
}) {
  const labelW = mmToPx(widthMm) * zoom
  const labelH = mmToPx(heightMm) * zoom
  const pxPerMm = SCREEN_PX_PER_MM * zoom

  const topTicks: ReactNode[] = []
  const leftTicks: ReactNode[] = []
  for (let mm = 0; mm <= Math.ceil(widthMm); mm++) {
    const x = padLeftPx * zoom + mm * pxPerMm
    const major = mm % 10 === 0
    topTicks.push(
      <div
        key={`t-${mm}`}
        className={`ruler-tick ${major ? 'major' : 'minor'}`}
        style={{ left: x }}
      >
        {major ? <span className="ruler-label">{mm}</span> : null}
      </div>,
    )
  }
  for (let mm = 0; mm <= Math.ceil(heightMm); mm++) {
    const y = padTopPx * zoom + mm * pxPerMm
    const major = mm % 10 === 0
    leftTicks.push(
      <div
        key={`l-${mm}`}
        className={`ruler-tick ${major ? 'major' : 'minor'}`}
        style={{ top: y }}
      >
        {major ? <span className="ruler-label">{mm}</span> : null}
      </div>,
    )
  }

  return (
    <>
      <div className="ruler-corner" aria-hidden />
      <div
        className="ruler ruler-top"
        style={{ width: labelW + (padLeftPx + padRightPx) * zoom }}
        aria-hidden
      >
        {topTicks}
      </div>
      <div
        className="ruler ruler-left"
        style={{ height: labelH + (padTopPx + padBottomPx) * zoom }}
        aria-hidden
      >
        {leftTicks}
      </div>
    </>
  )
}

export function LabelCanvas({
  doc,
  previewData,
  selectedIds,
  snapMm = 0,
  showGrid = false,
  showRulers = true,
  zoom = null,
  onEffectiveZoom,
  editable = true,
  onSelect,
  onMarqueeSelect,
  onEditFocus,
  onUpdateElement,
  onUpdateElements,
  onActivate,
  onCanvasMenu,
  onDeleteSelected,
  onStatus,
  photoCrop = null,
  onPhotoCrop,
  onCancelPhotoCrop,
}: Props) {
  const trRef = useRef<Konva.Transformer>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const multiDragStart = useRef<Map<string, { x: number; y: number }> | null>(
    null,
  )
  /**
   * True while an object is being dragged. Must be a ref — setState on
   * dragStart re-renders controlled Konva x/y and snaps the node back.
   */
  const draggingRef = useRef(false)
  /**
   * Live mm positions while dragging. Any React re-render mid-drag must read
   * these instead of stale element.x/y — otherwise Text/barcode jump back.
   */
  const liveDragPos = useRef<Map<string, { x: number; y: number }>>(new Map())
  /** Inline value editor only after double-click — single click stays free for drag. */
  const [valueEditId, setValueEditId] = useState<string | null>(null)
  const [fitZoom, setFitZoom] = useState(1)
  const [marqueeMm, setMarqueeMm] = useState<{
    x0: number
    y0: number
    x1: number
    y1: number
  } | null>(null)
  const marqueeDrag = useRef<{
    startClient: { x: number; y: number }
    start: { xMm: number; yMm: number }
    shift: boolean
    active: boolean
    prevCursor: string
  } | null>(null)
  const marqueeListeners = useRef<{
    onMove: (ev: MouseEvent) => void
    onUp: (ev: MouseEvent) => void
  } | null>(null)
  /** Crop marquee while Cut/Copy photo mode is active. */
  const [photoCropMm, setPhotoCropMm] = useState<{
    x0: number
    y0: number
    x1: number
    y1: number
  } | null>(null)
  const photoCropDrag = useRef<{
    elementId: string
    mode: 'crop' | 'cut' | 'copy'
    bounds: { x: number; y: number; w: number; h: number }
    startClient: { x: number; y: number }
    start: { xMm: number; yMm: number }
    active: boolean
    prevCursor: string
  } | null>(null)
  const photoCropListeners = useRef<{
    onMove: (ev: MouseEvent) => void
    onUp: (ev: MouseEvent) => void
  } | null>(null)
  const accentStroke = tokenColor('--color-accent', '#D0D0D0')
  const accentFill = tokenColor('--color-accent-subtle', 'rgba(208,208,208,0.12)')
  const selectedId = selectedIds[selectedIds.length - 1] ?? null
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const padsMm = useMemo(() => computeStagePadsMm(doc), [doc])
  const padLeftPx = mmToPx(padsMm.left)
  const padTopPx = mmToPx(padsMm.top)
  const padRightPx = mmToPx(padsMm.right)
  const padBottomPx = mmToPx(padsMm.bottom)
  const width = mmToPx(doc.size.w)
  const height = mmToPx(doc.size.h)
  const baseStageW = width + padLeftPx + padRightPx
  const baseStageH = height + padTopPx + padBottomPx

  // Drop the overlay when the selection leaves that object.
  useEffect(() => {
    if (valueEditId && !selectedIds.includes(valueEditId)) {
      setValueEditId(null)
    }
  }, [selectedIds, valueEditId])

  function detachMarqueeListeners() {
    const listeners = marqueeListeners.current
    if (!listeners) return
    window.removeEventListener('mousemove', listeners.onMove)
    window.removeEventListener('mouseup', listeners.onUp)
    marqueeListeners.current = null
  }

  function restoreMarqueeCursor(prev?: string) {
    const stage = stageRef.current
    if (!stage) return
    stage.container().style.cursor = prev ?? ''
  }

  function cancelMarquee() {
    const drag = marqueeDrag.current
    if (!drag) return
    detachMarqueeListeners()
    marqueeDrag.current = null
    setMarqueeMm(null)
    restoreMarqueeCursor(drag.prevCursor)
  }

  function detachPhotoCropListeners() {
    const listeners = photoCropListeners.current
    if (!listeners) return
    window.removeEventListener('mousemove', listeners.onMove)
    window.removeEventListener('mouseup', listeners.onUp)
    photoCropListeners.current = null
  }

  function cancelPhotoCropDrag() {
    const drag = photoCropDrag.current
    if (!drag) return
    detachPhotoCropListeners()
    photoCropDrag.current = null
    setPhotoCropMm(null)
    restoreMarqueeCursor(drag.prevCursor)
  }

  function clampToBounds(
    xMm: number,
    yMm: number,
    bounds: { x: number; y: number; w: number; h: number },
  ) {
    return {
      xMm: Math.min(Math.max(xMm, bounds.x), bounds.x + bounds.w),
      yMm: Math.min(Math.max(yMm, bounds.y), bounds.y + bounds.h),
    }
  }

  function finishPhotoCrop(clientX: number, clientY: number) {
    const drag = photoCropDrag.current
    detachPhotoCropListeners()
    photoCropDrag.current = null
    setPhotoCropMm(null)
    if (drag) restoreMarqueeCursor(drag.prevCursor)
    if (!drag || !editable || !onPhotoCrop) return

    if (!drag.active) {
      // Tiny click — stay in crop mode (status already shows the hint).
      return
    }

    const end = clampToBounds(
      pointerToMm(clientX, clientY).xMm,
      pointerToMm(clientX, clientY).yMm,
      drag.bounds,
    )
    const x0 = Math.min(drag.start.xMm, end.xMm)
    const y0 = Math.min(drag.start.yMm, end.yMm)
    const x1 = Math.max(drag.start.xMm, end.xMm)
    const y1 = Math.max(drag.start.yMm, end.yMm)
    const w = x1 - x0
    const h = y1 - y0
    // Ignore hairline crops — nothing is cut or copied.
    if (w < MIN_CROP_MM || h < MIN_CROP_MM) return

    onPhotoCrop({
      elementId: drag.elementId,
      mode: drag.mode,
      rectMm: { x: x0, y: y0, w, h },
    })
  }

  function beginPhotoCrop(
    e: MouseEvent,
    el: ImageElement,
    mode: 'crop' | 'cut' | 'copy',
  ) {
    if (!editable || e.button !== 0 || photoCropDrag.current) return
    e.preventDefault()
    e.stopPropagation()
    cancelMarquee()

    const stage = stageRef.current
    const container = stage?.container()
    const prevCursor = container?.style.cursor ?? ''
    const bounds = { x: el.x, y: el.y, w: el.w, h: el.h }
    const raw = pointerToMm(e.clientX, e.clientY)
    const start = clampToBounds(raw.xMm, raw.yMm, bounds)
    photoCropDrag.current = {
      elementId: el.id,
      mode,
      bounds,
      startClient: { x: e.clientX, y: e.clientY },
      start,
      active: false,
      prevCursor,
    }
    if (container) container.style.cursor = 'crosshair'

    const onMove = (ev: MouseEvent) => {
      const drag = photoCropDrag.current
      if (!drag) return
      const dist = Math.hypot(
        ev.clientX - drag.startClient.x,
        ev.clientY - drag.startClient.y,
      )
      if (!drag.active) {
        if (dist < MARQUEE_MIN_PX) return
        drag.active = true
      }
      const end = clampToBounds(
        pointerToMm(ev.clientX, ev.clientY).xMm,
        pointerToMm(ev.clientX, ev.clientY).yMm,
        drag.bounds,
      )
      setPhotoCropMm({
        x0: Math.min(drag.start.xMm, end.xMm),
        y0: Math.min(drag.start.yMm, end.yMm),
        x1: Math.max(drag.start.xMm, end.xMm),
        y1: Math.max(drag.start.yMm, end.yMm),
      })
    }
    const onUp = (ev: MouseEvent) => {
      finishPhotoCrop(ev.clientX, ev.clientY)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    photoCropListeners.current = { onMove, onUp }
  }

  useEffect(() => {
    function onEsc(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (photoCropDrag.current) {
        e.preventDefault()
        cancelPhotoCropDrag()
        onCancelPhotoCrop?.()
        return
      }
      if (photoCrop) {
        e.preventDefault()
        onCancelPhotoCrop?.()
        return
      }
      if (marqueeDrag.current) {
        e.preventDefault()
        cancelMarquee()
        return
      }
      setValueEditId(null)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [photoCrop, onCancelPhotoCrop])

  // Clear in-progress crop rect if mode is dismissed from App.
  useEffect(() => {
    if (!photoCrop) {
      cancelPhotoCropDrag()
    }
  }, [photoCrop])

  // Own the pointer at the stage DOM boundary while cropping. Konva shapes,
  // the transformer, and the normal marquee can no longer steal this drag.
  useEffect(() => {
    const stage = stageRef.current
    const container = stage?.container()
    if (!container || !photoCrop || !editable) return

    const target = doc.elements.find(
      (el): el is ImageElement =>
        el.id === photoCrop.elementId && el.type === 'image' && Boolean(el.src),
    )
    if (!target) return

    const previousCursor = container.style.cursor
    container.style.cursor = 'crosshair'

    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return
      // Crop mode exclusively owns left-drag until completion or Esc.
      event.preventDefault()
      event.stopPropagation()
      const point = pointerToMm(event.clientX, event.clientY)
      if (!pointHitsElement(target, doc, point.xMm, point.yMm)) return
      beginPhotoCrop(event, target, photoCrop.mode)
    }

    // Capture runs before Konva dispatches the event to whichever shape is
    // under the pointer.
    container.addEventListener('mousedown', onMouseDown, true)
    return () => {
      container.removeEventListener('mousedown', onMouseDown, true)
      if (!photoCropDrag.current) container.style.cursor = previousCursor
    }
  }, [photoCrop, editable, doc.elements, doc])

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return

    const recompute = () => {
      const ruler = showRulers ? 28 : 0
      const metaReserve = 36
      const pad = 12
      const availW = Math.max(120, el.clientWidth - ruler - pad)
      const availH = Math.max(120, el.clientHeight - ruler - metaReserve - pad)
      const byW = availW / baseStageW
      const byH = availH / baseStageH
      const next = Math.min(byW, byH, 4) * 0.96
      setFitZoom(Math.max(0.5, next))
    }

    recompute()
    const ro = new ResizeObserver(recompute)
    ro.observe(el)
    return () => ro.disconnect()
  }, [baseStageW, baseStageH, showRulers])

  const z = Math.min(4, Math.max(0.5, zoom ?? fitZoom))

  useEffect(() => {
    onEffectiveZoom?.(z)
  }, [z, onEffectiveZoom])

  const stageW = baseStageW * z
  const stageH = baseStageH * z

  const orderedElements = useMemo(
    () => renderOrder(doc.elements, doc),
    [doc.elements, doc.size],
  )

  const selectedEl = doc.elements.find((e) => e.id === selectedId)

  /** A square symbology must stay square, so it only gets corner handles. */
  const squareBarcodeLock = useMemo(() => {
    if (selectedIds.length !== 1) return false
    if (!selectedEl || selectedEl.type !== 'barcode') return false
    return isSquareBarcodeSymbology(selectedEl.symbology)
  }, [selectedEl, selectedIds.length])

  // Only square barcodes lock aspect. Text must resize freely — keepRatio on
  // text made the wrap box huge and then clamp refused to move it downward
  // until the user shrunk the box first.
  const keepTransformRatio = squareBarcodeLock

  /** ~2 CSS px outline so selection stays crisp at any zoom. */
  const selectionStrokeWidth = 2 / z

  const inlineTarget =
    editable &&
    !draggingRef.current &&
    valueEditId &&
    selectedIds.length === 1 &&
    selectedEl &&
    selectedEl.id === valueEditId &&
    (selectedEl.type === 'text' || selectedEl.type === 'barcode')
      ? (selectedEl as ValueElement)
      : null

  // Drop live drag coords once the document has the same x/y.
  useEffect(() => {
    if (liveDragPos.current.size === 0) return
    if (draggingRef.current) return
    for (const [id, pos] of [...liveDragPos.current.entries()]) {
      const el = doc.elements.find((item) => item.id === id)
      if (
        el &&
        Math.abs(el.x - pos.x) < 0.05 &&
        Math.abs(el.y - pos.y) < 0.05
      ) {
        liveDragPos.current.delete(id)
      }
    }
  }, [doc.elements])

  useEffect(() => {
    const stage = stageRef.current
    const tr = trRef.current
    if (!stage || !tr) return
    if (!selectedIds.length || !editable || photoCrop) {
      tr.nodes([])
      tr.getLayer()?.batchDraw()
      return
    }
    // Attach handles to every selected node that exists on the stage.
    const nodes = selectedIds
      .map((id) => stage.findOne(`#${CSS.escape(id)}`))
      .filter((n): n is Konva.Node => {
        if (!n) return false
        // Full-bleed outline uses listening=false while unselected — skip if present.
        return n.listening()
      })
    tr.nodes(nodes)
    tr.getLayer()?.batchDraw()
  }, [selectedIds, doc.elements, z, editable, photoCrop])

  // Block Chrome's native canvas menu ("Save Image As…") even if a Konva
  // shape forgets preventDefault — blank/marquee hits used to leak through.
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const el = stage.container()
    const block = (evt: Event) => {
      evt.preventDefault()
    }
    el.addEventListener('contextmenu', block)
    return () => el.removeEventListener('contextmenu', block)
  }, [])

  function pointerToMm(clientX: number, clientY: number): { xMm: number; yMm: number } {
    const stage = stageRef.current
    if (!stage) return { xMm: doc.size.w / 2, yMm: doc.size.h / 2 }
    const rect = stage.container().getBoundingClientRect()
    const xPx = (clientX - rect.left) / z - padLeftPx
    const yPx = (clientY - rect.top) / z - padTopPx
    return {
      xMm: xPx / SCREEN_PX_PER_MM,
      yMm: yPx / SCREEN_PX_PER_MM,
    }
  }

  function finishMarquee(clientX: number, clientY: number) {
    const drag = marqueeDrag.current
    detachMarqueeListeners()
    marqueeDrag.current = null
    setMarqueeMm(null)
    if (drag) restoreMarqueeCursor(drag.prevCursor)
    if (!drag || !editable) return

    // Never crossed the min-drag threshold → treat as click-to-deselect.
    if (!drag.active) {
      if (!drag.shift) {
        onSelect(null)
        setValueEditId(null)
      }
      return
    }

    const end = pointerToMm(clientX, clientY)
    const box = {
      x0: Math.min(drag.start.xMm, end.xMm),
      y0: Math.min(drag.start.yMm, end.yMm),
      x1: Math.max(drag.start.xMm, end.xMm),
      y1: Math.max(drag.start.yMm, end.yMm),
    }
    // Label outline is decorative chrome — never grab it with the box.
    const ids = doc.elements
      .filter(
        (el) =>
          !isFullBleedBorder(el, doc) &&
          aabbIntersectsBox(visualAabb(el), box),
      )
      .map((el) => el.id)

    if (onMarqueeSelect) {
      onMarqueeSelect(ids, { additive: drag.shift })
    } else if (ids.length) {
      onSelect(ids[ids.length - 1]!, { additive: drag.shift })
    } else if (!drag.shift) {
      onSelect(null)
    }
  }

  function beginMarquee(e: Konva.KonvaEventObject<MouseEvent>) {
    // Left button only — ignore middle/right (context menu uses right-click).
    if (!editable || e.evt.button !== 0) return
    // Cut/Copy photo crop mode owns the pointer — don't start a select marquee.
    if (photoCrop) return
    e.cancelBubble = true
    e.evt.preventDefault()

    const stage = stageRef.current
    const container = stage?.container()
    const prevCursor = container?.style.cursor ?? ''
    const start = pointerToMm(e.evt.clientX, e.evt.clientY)
    marqueeDrag.current = {
      startClient: { x: e.evt.clientX, y: e.evt.clientY },
      start,
      shift: e.evt.shiftKey,
      active: false,
      prevCursor,
    }
    setValueEditId(null)

    const onMove = (ev: MouseEvent) => {
      const drag = marqueeDrag.current
      if (!drag) return
      const dist = Math.hypot(
        ev.clientX - drag.startClient.x,
        ev.clientY - drag.startClient.y,
      )
      if (!drag.active) {
        if (dist < MARQUEE_MIN_PX) return
        drag.active = true
        if (container) container.style.cursor = 'crosshair'
        try {
          if (!sessionStorage.getItem(MARQUEE_HINT_KEY)) {
            sessionStorage.setItem(MARQUEE_HINT_KEY, '1')
            onStatus?.(
              drag.shift
                ? 'Marquee — Shift adds/toggles · Esc cancels · ⌘A select all'
                : 'Marquee select — Shift+drag to add · Esc cancels · ⌘A select all',
            )
          }
        } catch {
          /* private mode */
        }
      }
      const cur = pointerToMm(ev.clientX, ev.clientY)
      const s = drag.start
      setMarqueeMm({
        x0: Math.min(s.xMm, cur.xMm),
        y0: Math.min(s.yMm, cur.yMm),
        x1: Math.max(s.xMm, cur.xMm),
        y1: Math.max(s.yMm, cur.yMm),
      })
    }
    const onUp = (ev: MouseEvent) => {
      finishMarquee(ev.clientX, ev.clientY)
    }
    marqueeListeners.current = { onMove, onUp }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  useEffect(() => {
    return () => {
      detachMarqueeListeners()
      marqueeDrag.current = null
      detachPhotoCropListeners()
      photoCropDrag.current = null
    }
  }, [])

  function handleContextMenu(
    e: Konva.KonvaEventObject<PointerEvent>,
    elementId: string | null,
  ) {
    if (!onCanvasMenu) return
    e.evt.preventDefault()
    e.cancelBubble = true
    const { xMm, yMm } = pointerToMm(e.evt.clientX, e.evt.clientY)
    const hitId =
      elementId ?? hitTestElement(doc.elements, doc, xMm, yMm)
    if (hitId && !selectedSet.has(hitId)) onSelect(hitId)
    onCanvasMenu({
      clientX: e.evt.clientX,
      clientY: e.evt.clientY,
      xMm,
      yMm,
      elementId: hitId,
    })
  }

  function beginMultiDrag(id: string) {
    draggingRef.current = true
    if (!selectedSet.has(id) || selectedIds.length < 2) {
      multiDragStart.current = null
      return
    }
    const map = new Map<string, { x: number; y: number }>()
    for (const sid of selectedIds) {
      const el = doc.elements.find((e) => e.id === sid)
      if (el) map.set(sid, { x: el.x, y: el.y })
    }
    multiDragStart.current = map
  }

  /** Always pass explicit x/y — prefer live drag coords over stale doc props. */
  function xyProps(id: string, xMm: number, yMm: number) {
    const live = liveDragPos.current.get(id)
    return {
      x: mmToPx(live?.x ?? xMm),
      y: mmToPx(live?.y ?? yMm),
    }
  }

  function trackDragPos(
    id: string,
    e: Konva.KonvaEventObject<DragEvent>,
  ) {
    liveDragPos.current.set(id, {
      x: e.target.x() / SCREEN_PX_PER_MM,
      y: e.target.y() / SCREEN_PX_PER_MM,
    })
  }

  function startElementDrag(
    id: string,
    e?: Konva.KonvaEventObject<DragEvent>,
  ) {
    if (e) {
      e.cancelBubble = true
      trackDragPos(id, e)
    } else {
      const el = doc.elements.find((item) => item.id === id)
      if (el) liveDragPos.current.set(id, { x: el.x, y: el.y })
    }
    // Detach transformer while dragging — it was resetting text to the
    // pre-drag box as soon as the pointer moved.
    trRef.current?.nodes([])
    trRef.current?.getLayer()?.batchDraw()
    beginMultiDrag(id)
    if (multiDragStart.current) {
      for (const [sid, pos] of multiDragStart.current) {
        if (!liveDragPos.current.has(sid)) {
          liveDragPos.current.set(sid, { x: pos.x, y: pos.y })
        }
      }
    }
  }

  function endElementDrag(
    id: string,
    e: Konva.KonvaEventObject<DragEvent>,
  ) {
    e.cancelBubble = true
    trackDragPos(id, e)
    applyPos(id, e)
    // Re-attach selection handles after we cleared them on drag start.
    requestAnimationFrame(() => {
      const tr = trRef.current
      const stage = stageRef.current
      if (!tr || !stage || !selectedIds.length) return
      const nodes = selectedIds
        .map((sid) => stage.findOne(`#${CSS.escape(sid)}`))
        .filter((n): n is Konva.Node => Boolean(n))
      tr.nodes(nodes)
      tr.getLayer()?.batchDraw()
    })
  }

  /** Keep sibling selection nodes moving with the dragged one (live). */
  function syncMultiDragMove(
    id: string,
    e: Konva.KonvaEventObject<DragEvent>,
  ) {
    trackDragPos(id, e)
    const start = multiDragStart.current
    const stage = stageRef.current
    if (!start || !start.has(id) || !stage) return
    const origin = start.get(id)!
    const dx = e.target.x() / SCREEN_PX_PER_MM - origin.x
    const dy = e.target.y() / SCREEN_PX_PER_MM - origin.y
    for (const [sid, pos] of start) {
      if (sid === id) continue
      const next = { x: pos.x + dx, y: pos.y + dy }
      liveDragPos.current.set(sid, next)
      const node = stage.findOne(`#${CSS.escape(sid)}`)
      if (!node) continue
      node.x(mmToPx(next.x))
      node.y(mmToPx(next.y))
    }
  }

  /**
   * Keep designer free to place past the stock edge (off-label objects stay
   * selectable). Print still uses the white stock bounds.
   */
  function containedPatch(
    _id: string,
    patch: Partial<LabelElement>,
  ): Partial<LabelElement> {
    return patch
  }

  function applyPos(id: string, e: Konva.KonvaEventObject<DragEvent>) {
    const start = multiDragStart.current
    const newX = e.target.x() / SCREEN_PX_PER_MM
    const newY = e.target.y() / SCREEN_PX_PER_MM
    draggingRef.current = false
    const stage = e.target.getStage()
    if (start && start.has(id) && onUpdateElements) {
      const origin = start.get(id)!
      const dx = newX - origin.x
      const dy = newY - origin.y
      const patches = [...start.entries()].map(([sid, pos]) => ({
        id: sid,
        patch: containedPatch(
          sid,
          snapPatch({ x: pos.x + dx, y: pos.y + dy }, snapMm),
        ),
      }))
      multiDragStart.current = null
      for (const p of patches) {
        if (typeof p.patch.x === 'number' && typeof p.patch.y === 'number') {
          liveDragPos.current.set(p.id, { x: p.patch.x, y: p.patch.y })
          const node = stage?.findOne(`#${CSS.escape(p.id)}`)
          if (node) {
            node.position({
              x: mmToPx(p.patch.x),
              y: mmToPx(p.patch.y),
            })
          }
        }
      }
      onUpdateElements(patches)
      return
    }
    multiDragStart.current = null
    const patch = containedPatch(
      id,
      snapPatch({ x: newX, y: newY }, snapMm),
    )
    if (typeof patch.x === 'number' && typeof patch.y === 'number') {
      liveDragPos.current.set(id, { x: patch.x, y: patch.y })
      e.target.position({ x: mmToPx(patch.x), y: mmToPx(patch.y) })
    }
    onUpdateElement(id, patch)
  }

  /**
   * Select on pointer-down, but do not collapse an existing multi-selection
   * when pressing an already-selected node — that would clear selectedIds
   * before dragStart and break group drag.
   */
  function selectOnPointer(id: string, additive?: boolean) {
    if (!additive && selectedSet.has(id)) {
      // Arm multi-drag immediately so a racey selection update cannot
      // shrink selectedIds before Konva's dragStart fires.
      beginMultiDrag(id)
      return
    }
    onSelect(id, { additive: Boolean(additive) })
  }

  function selectShape(
    id: string,
    e?: Konva.KonvaEventObject<MouseEvent | Event>,
  ) {
    if (e) e.cancelBubble = true
    const additive = Boolean(
      e && 'evt' in e && (e.evt as MouseEvent).shiftKey,
    )
    selectOnPointer(id, additive)
  }

  function displayText(el: TextLikeElement): string {
    return el.type === 'datetime'
      ? resolveDateTime(el, previewData)
      : resolveElementPlainContent(el, previewData)
  }

  /** Marquee catches what the user can see, not a text box full of dead width. */
  function visualAabb(el: LabelElement) {
    if (el.type !== 'text' && el.type !== 'datetime') return elementAabb(el)
    const box = textGlyphBox(el, displayText(el), {
      labelWidthMm: doc.size.w,
    })
    return {
      x0: el.x + box.glyphX,
      y0: el.y + box.glyphY,
      x1: el.x + box.glyphX + box.glyphW,
      y1: el.y + box.glyphY + box.glyphH,
    }
  }

  /**
   * Konva parks a transformer gesture on each node as `scale`, which React
   * never reads back — nothing persists until we bake it into millimetres.
   * Reading every attached node keeps single and multi selection on one path,
   * and one batched patch keeps the whole gesture as a single undo step.
   */
  function applyMultiTransform() {
    const tr = trRef.current
    if (!tr) return
    const nodes = tr.nodes()
    if (!nodes.length) return

    const patches: { id: string; patch: Partial<LabelElement> }[] = []
    for (const node of nodes) {
      const id = node.id()
      const el = id ? doc.elements.find((e) => e.id === id) : undefined
      if (!el) continue
      const scaleX = Math.abs(node.scaleX()) || 1
      const scaleY = Math.abs(node.scaleY()) || 1
      const rotation = node.rotation()
      node.scaleX(1)
      node.scaleY(1)
      const raw = snapPatch(
        geometryAfterScale(
          el,
          el.type === 'text' || el.type === 'datetime'
            ? displayText(el)
            : '',
          {
            x: node.x() / SCREEN_PX_PER_MM,
            y: node.y() / SCREEN_PX_PER_MM,
            scaleX,
            scaleY,
            rotation,
          },
        ),
        snapMm,
      )
      const patch = containedPatch(el.id, raw)
      if (typeof patch.x === 'number' && typeof patch.y === 'number') {
        node.position({ x: mmToPx(patch.x), y: mmToPx(patch.y) })
      }
      patches.push({ id: el.id, patch })
    }

    if (!patches.length) return
    if (patches.length > 1 && onUpdateElements) {
      onUpdateElements(patches)
    } else {
      onUpdateElement(patches[0].id, patches[0].patch)
    }
  }

  const zoomPct = useMemo(() => Math.round(z * 100), [z])
  // Always allow free move while designing — no select/edit mode gate.
  const drag = editable !== false

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <div className={`canvas-stage-frame ${showRulers ? 'with-rulers' : ''}`}>
        {showRulers && (
          <MmRulers
            widthMm={doc.size.w}
            heightMm={doc.size.h}
            zoom={z}
            padLeftPx={padLeftPx}
            padTopPx={padTopPx}
            padRightPx={padRightPx}
            padBottomPx={padBottomPx}
          />
        )}
        <div className="canvas-stage-scroll">
          <Stage
            ref={stageRef}
            width={stageW}
            height={stageH}
            scaleX={z}
            scaleY={z}
            className="label-stage"
            onMouseDown={(e) => {
              if (e.target === e.target.getStage()) {
                onSelect(null)
                setValueEditId(null)
              }
            }}
            onContextMenu={(e) => {
              // Blank area bubbles here (stage itself, or the marquee hit-rect).
              // Element handlers cancelBubble after opening Object/Photo menu.
              // Always open the app menu — never let Chrome steal the event.
              handleContextMenu(e, null)
            }}
          >
            <Layer x={padLeftPx} y={padTopPx} listening={drag}>
              {/* Underlay: marquee / empty-canvas hits only when no object is on top. */}
              {editable && (
                <Rect
                  x={-padLeftPx}
                  y={-padTopPx}
                  width={width + padLeftPx + padRightPx}
                  height={height + padTopPx + padBottomPx}
                  fill="rgba(0,0,0,0.001)"
                  listening
                  onMouseDown={beginMarquee}
                  onContextMenu={(e) => handleContextMenu(e, null)}
                />
              )}
            </Layer>
            <Layer x={padLeftPx} y={padTopPx}>
              <Rect
                x={0}
                y={0}
                width={width}
                height={height}
                fill="#ffffff"
                shadowColor="rgba(0,0,0,0.45)"
                shadowBlur={16}
                shadowOffsetY={4}
                listening={false}
              />
              {/* Stock edge — printable area; objects may sit outside and stay selectable. */}
              <Rect
                x={0}
                y={0}
                width={width}
                height={height}
                stroke="#94a3b8"
                strokeWidth={1 / z}
                dash={[5 / z, 4 / z]}
                listening={false}
                perfectDrawEnabled={false}
              />

              {showGrid && (
                <GridLines widthMm={doc.size.w} heightMm={doc.size.h} stepMm={1} />
              )}

              {orderedElements.map((el) => {
                const opacity = isElementVisibleOnCanvas(el, previewData)
                  ? el.hideOnPrint
                    ? 0.4
                    : 1
                  : 0.35
                if (el.type === 'text' || el.type === 'datetime') {
                  const display = displayText(el)
                  const isSel = selectedSet.has(el.id)
                  return (
                    <DraggableTextNode
                      key={el.id}
                      el={el}
                      display={display}
                      selected={isSel}
                      opacity={opacity}
                      draggable={drag}
                      selectionStrokeWidth={selectionStrokeWidth}
                      labelWidthMm={doc.size.w}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onTap={() => selectShape(el.id)}
                      onDragStart={(e) => startElementDrag(el.id, e)}
                      onDragMove={(e) => syncMultiDragMove(el.id, e)}
                      onDblClick={() => {
                        if (el.type === 'text') {
                          setValueEditId(el.id)
                          onEditFocus?.(el.id)
                        } else {
                          onActivate?.(el.id)
                        }
                      }}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => endElementDrag(el.id, e)}
                    />
                  )
                }

                if (el.type === 'rect') {
                  const outline = isFullBleedBorder(el, doc)
                  const canHit = !outline || selectedSet.has(el.id)
                  const isSel = selectedSet.has(el.id)
                  return (
                    <Rect
                      key={el.id}
                      id={el.id}
                      {...xyProps(el.id, el.x, el.y)}
                      width={mmToPx(el.w)}
                      height={mmToPx(el.h)}
                      fill={
                        el.fill === 'transparent' || !el.fill
                          ? undefined
                          : el.fill
                      }
                      stroke={
                        isSel ? SELECTION_STROKE : el.stroke || '#0B1F1A'
                      }
                      strokeWidth={
                        isSel
                          ? Math.max(
                              mmToPx(el.strokeWidth ?? 0.3),
                              selectionStrokeWidth,
                            )
                          : mmToPx(el.strokeWidth ?? 0.3)
                      }
                      opacity={opacity}
                      listening={canHit}
                      perfectDrawEnabled={false}
                      draggable={drag && canHit}
                      onMouseDown={(e) => {
                        if (!canHit) return
                        selectShape(el.id, e)
                      }}
                      onTap={() => {
                        if (canHit) selectShape(el.id)
                      }}
                      onDragStart={(e) => startElementDrag(el.id, e)}
                      onDragMove={(e) => syncMultiDragMove(el.id, e)}
                      onDblClick={() => onActivate?.(el.id)}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => endElementDrag(el.id, e)}
                    />
                  )
                }

                if (el.type === 'line') {
                  const isSel = selectedSet.has(el.id)
                  return (
                    <Line
                      key={el.id}
                      id={el.id}
                      points={[0, 0, mmToPx(el.w), 0]}
                      {...xyProps(el.id, el.x, el.y)}
                      stroke={
                        isSel ? SELECTION_STROKE : el.stroke || '#0B1F1A'
                      }
                      strokeWidth={
                        isSel
                          ? Math.max(
                              mmToPx(el.strokeWidth ?? 0.4),
                              selectionStrokeWidth,
                            )
                          : mmToPx(el.strokeWidth ?? 0.4)
                      }
                      opacity={opacity}
                      draggable={drag}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onTap={() => selectShape(el.id)}
                      onDragStart={(e) => startElementDrag(el.id, e)}
                      onDragMove={(e) => syncMultiDragMove(el.id, e)}
                      onDblClick={() => onActivate?.(el.id)}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => endElementDrag(el.id, e)}
                    />
                  )
                }

                if (el.type === 'barcode') {
                  const pos = xyProps(el.id, el.x, el.y)
                  return (
                    <BarcodeImage
                      key={el.id}
                      element={el}
                      data={previewData}
                      doc={doc}
                      selected={selectedSet.has(el.id)}
                      opacity={opacity}
                      draggable={drag}
                      selectionStrokeWidth={selectionStrokeWidth}
                      x={pos.x}
                      y={pos.y}
                      onSelect={(additive) =>
                        selectOnPointer(el.id, additive)
                      }
                      onEditFocus={() => {
                        setValueEditId(el.id)
                        onEditFocus?.(el.id)
                      }}
                      onActivate={() => onActivate?.(el.id)}
                      onContextMenu={(e) =>
                        handleContextMenu(
                          e as Konva.KonvaEventObject<PointerEvent>,
                          el.id,
                        )
                      }
                      onChange={(patch) =>
                        onUpdateElement(
                          el.id,
                          containedPatch(el.id, snapPatch(patch, snapMm)),
                        )
                      }
                      onDragStartExtra={() => startElementDrag(el.id)}
                      onDragMoveExtra={(e) => syncMultiDragMove(el.id, e)}
                      onDragEndPos={(e) => endElementDrag(el.id, e)}
                    />
                  )
                }

                if (el.type === 'image') {
                  const cropping =
                    Boolean(photoCrop) && photoCrop!.elementId === el.id
                  const pos = xyProps(el.id, el.x, el.y)
                  return (
                    <ImageNode
                      key={el.id}
                      element={el}
                      selected={selectedSet.has(el.id)}
                      opacity={opacity}
                      snapMm={snapMm}
                      selectionStrokeWidth={selectionStrokeWidth}
                      draggable={drag && !photoCrop}
                      cropActive={cropping}
                      x={pos.x}
                      y={pos.y}
                      onSelect={(additive) =>
                        selectOnPointer(el.id, additive)
                      }
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onChange={(patch) =>
                        onUpdateElement(el.id, containedPatch(el.id, patch))
                      }
                      onDragStartExtra={() => startElementDrag(el.id)}
                      onDragMoveExtra={(e) => syncMultiDragMove(el.id, e)}
                      onDragEndPos={(e) => endElementDrag(el.id, e)}
                    />
                  )
                }

                if (el.type === 'table') {
                  const cols = el.columns
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                  const fields = el.columnFields
                    .split(',')
                    .map((s) => s.trim())
                  const nCols = Math.max(1, cols.length)
                  const headerOn = el.showHeader !== false
                  const dataRows = Math.max(1, el.rows)
                  const totalRows = dataRows + (headerOn ? 1 : 0)
                  const colW = el.w / nCols
                  const rowH = el.h / totalRows
                  const cells: ReactNode[] = []
                  for (let r = 0; r < totalRows; r++) {
                    for (let c = 0; c < nCols; c++) {
                      const cell =
                        headerOn && r === 0
                          ? cols[c] ?? ''
                          : resolveTemplate(fields[c] ?? '', previewData)
                      cells.push(
                        <Text
                          key={`${el.id}-${r}-${c}`}
                          x={mmToPx(c * colW + 0.4)}
                          y={mmToPx(r * rowH + 0.3)}
                          width={mmToPx(colW - 0.6)}
                          height={mmToPx(rowH - 0.4)}
                          text={cell}
                          fontSize={mmToPx(
                            headerOn && r === 0
                              ? (el.headerFontSize ?? el.fontSize)
                              : el.fontSize,
                          )}
                          fontStyle={
                            headerOn && r === 0 ? 'bold' : 'normal'
                          }
                          fill="#0B1F1A"
                          listening={false}
                        />,
                      )
                    }
                  }
                  for (let c = 1; c < nCols; c++) {
                    cells.push(
                      <Line
                        key={`${el.id}-v${c}`}
                        points={[
                          mmToPx(c * colW),
                          0,
                          mmToPx(c * colW),
                          mmToPx(el.h),
                        ]}
                        stroke={el.stroke || '#0B1F1A'}
                        strokeWidth={mmToPx(el.strokeWidth ?? 0.25)}
                        listening={false}
                      />,
                    )
                  }
                  for (let r = 1; r < totalRows; r++) {
                    cells.push(
                      <Line
                        key={`${el.id}-h${r}`}
                        points={[
                          0,
                          mmToPx(r * rowH),
                          mmToPx(el.w),
                          mmToPx(r * rowH),
                        ]}
                        stroke={el.stroke || '#0B1F1A'}
                        strokeWidth={mmToPx(el.strokeWidth ?? 0.25)}
                        listening={false}
                      />,
                    )
                  }
                  const isSel = selectedSet.has(el.id)
                  return (
                    <Group
                      key={el.id}
                      id={el.id}
                      {...xyProps(el.id, el.x, el.y)}
                      opacity={opacity}
                      draggable={drag}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onTap={() => selectShape(el.id)}
                      onDragStart={(e) => startElementDrag(el.id, e)}
                      onDragMove={(e) => syncMultiDragMove(el.id, e)}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => endElementDrag(el.id, e)}
                    >
                      <Rect
                        width={mmToPx(el.w)}
                        height={mmToPx(el.h)}
                        fill="#fff"
                        stroke={
                          isSel ? SELECTION_STROKE : el.stroke || '#0B1F1A'
                        }
                        strokeWidth={
                          isSel
                            ? Math.max(
                                mmToPx(el.strokeWidth ?? 0.25),
                                selectionStrokeWidth,
                              )
                            : mmToPx(el.strokeWidth ?? 0.25)
                        }
                      />
                      {cells}
                    </Group>
                  )
                }

                if (el.type === 'rfid') {
                  const isSel = selectedSet.has(el.id)
                  return (
                    <Group
                      key={el.id}
                      id={el.id}
                      {...xyProps(el.id, el.x, el.y)}
                      opacity={opacity}
                      draggable={drag}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onTap={() => selectShape(el.id)}
                      onDragStart={(e) => startElementDrag(el.id, e)}
                      onDragMove={(e) => syncMultiDragMove(el.id, e)}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => endElementDrag(el.id, e)}
                    >
                      <Rect
                        width={mmToPx(el.w)}
                        height={mmToPx(el.h)}
                        fill="#f5f5f5"
                        stroke={isSel ? SELECTION_STROKE : '#0B1F1A'}
                        strokeWidth={
                          isSel
                            ? Math.max(mmToPx(0.35), selectionStrokeWidth)
                            : mmToPx(0.35)
                        }
                        dash={[4, 3]}
                      />
                      <Text
                        text={`RFID ${resolveTemplate(el.value, previewData).slice(0, 18)}`}
                        width={mmToPx(el.w)}
                        height={mmToPx(el.h)}
                        align="center"
                        verticalAlign="middle"
                        fontSize={mmToPx(2.4)}
                        fill="#0B1F1A"
                        listening={false}
                      />
                    </Group>
                  )
                }

                return null
              })}

              {marqueeMm && (
                <Rect
                  x={mmToPx(marqueeMm.x0)}
                  y={mmToPx(marqueeMm.y0)}
                  width={mmToPx(marqueeMm.x1 - marqueeMm.x0)}
                  height={mmToPx(marqueeMm.y1 - marqueeMm.y0)}
                  fill={accentFill}
                  stroke={accentStroke}
                  // Keep stroke ~1 CSS px crisp at any zoom (stage is scaled by z).
                  strokeWidth={1 / z}
                  dash={[6 / z, 4 / z]}
                  perfectDrawEnabled={false}
                  listening={false}
                />
              )}

              {photoCropMm && (
                <Rect
                  x={mmToPx(photoCropMm.x0)}
                  y={mmToPx(photoCropMm.y0)}
                  width={mmToPx(photoCropMm.x1 - photoCropMm.x0)}
                  height={mmToPx(photoCropMm.y1 - photoCropMm.y0)}
                  fill="rgba(225, 29, 72, 0.12)"
                  stroke={SELECTION_STROKE}
                  strokeWidth={1.5 / z}
                  dash={[8 / z, 5 / z]}
                  perfectDrawEnabled={false}
                  listening={false}
                />
              )}

              {editable && (
                <Transformer
                  ref={trRef}
                  rotateEnabled
                  // Dragging a handle past the far edge should clamp, not
                  // mirror — a flipped node's origin would not match the mm
                  // geometry we write back.
                  flipEnabled={false}
                  keepRatio={keepTransformRatio}
                  borderStroke={SELECTION_STROKE}
                  borderStrokeWidth={1 / z}
                  anchorStroke={SELECTION_STROKE}
                  anchorFill="#fff"
                  anchorSize={8}
                  enabledAnchors={
                    squareBarcodeLock
                      ? [
                          'top-left',
                          'top-right',
                          'bottom-left',
                          'bottom-right',
                        ]
                      : undefined
                  }
                  boundBoxFunc={(oldBox, newBox) => {
                    // Refuse a collapse, but never freeze an element that is
                    // already thin in that axis — a rule is 1 px tall and was
                    // impossible to resize under a flat minimum.
                    const collapsed = (next: number, prev: number) =>
                      Math.abs(next) < MIN_BOX_PX &&
                      Math.abs(prev) >= MIN_BOX_PX
                    return collapsed(newBox.width, oldBox.width) ||
                      collapsed(newBox.height, oldBox.height)
                      ? oldBox
                      : newBox
                  }}
                  onTransformEnd={() => applyMultiTransform()}
                />
              )}
            </Layer>
          </Stage>
          {inlineTarget && (
            <InlineEditor
              key={inlineTarget.id}
              element={inlineTarget}
              previewData={previewData}
              doc={doc}
              z={z}
              stageW={stageW}
              stageH={stageH}
              padLeftPx={padLeftPx}
              padTopPx={padTopPx}
              onChange={(patch) => onUpdateElement(inlineTarget.id, patch)}
              onChangeType={
                inlineTarget.type === 'barcode'
                  ? () => onActivate?.(inlineTarget.id)
                  : undefined
              }
              onDelete={() => {
                setValueEditId(null)
                onDeleteSelected?.()
              }}
            />
          )}
        </div>
      </div>
      <div className="canvas-meta">
        {doc.size.w.toFixed(1)} × {doc.size.h.toFixed(1)} mm · {doc.dpi} DPI ·{' '}
        {zoomPct}%
        {snapMm > 0 ? ` · snap ${snapMm} mm` : ''}
        {showRulers ? ' · rulers' : ''} ·{' '}
        {editable
          ? 'drag empty to marquee · ⌘A select all · double-click to edit'
          : 'select'}{' '}
        · right-click to add
      </div>
    </div>
  )
}

