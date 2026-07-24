import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
import type { DataRow, ImageElement, LabelDocument, LabelElement } from '../types/label'
import { snapPatch } from '../lib/align'
import { resolveDateTime } from '../lib/datetime'
import { isElementVisible } from '../lib/intelligent'
import { autoFitFontSize } from '../lib/textAutoFit'
import { mmToPx, SCREEN_PX_PER_MM } from '../lib/units'
import { resolveTemplate } from '../lib/resolve'
import { tokenColor } from '../lib/theme'
import { isSquareBarcodeSymbology } from '../lib/barcode'
import { BarcodeImage } from './BarcodeImage'

const STAGE_PAD = 20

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
  z,
  stageW,
  stageH,
  onChange,
  onChangeType,
  onDelete,
}: {
  element: ValueElement
  previewData: DataRow
  z: number
  stageW: number
  stageH: number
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
  const elLeft = (STAGE_PAD + mmToPx(element.x)) * z
  const elTop = (STAGE_PAD + mmToPx(element.y)) * z
  const elBottom = (STAGE_PAD + mmToPx(element.y + element.h)) * z
  const editorH = isBarcode ? 96 : 108
  let top = elBottom + 8
  if (top + editorH > stageH) top = Math.max(4, elTop - editorH - 8)
  let left = elLeft
  if (left + width > stageW) left = Math.max(0, stageW - width)

  const encoded = resolveTemplate(element.value, previewData)
  const hasTokens = element.value.includes('{{')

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

function ImageNode({
  element,
  selected,
  opacity = 1,
  snapMm,
  draggable = true,
  onSelect,
  onChange,
  onContextMenu,
  onDragStartExtra,
  onDragEndPos,
}: {
  element: ImageElement
  selected: boolean
  opacity?: number
  snapMm: number
  draggable?: boolean
  onSelect: (additive?: boolean) => void
  onChange: (patch: Partial<ImageElement>) => void
  onContextMenu?: (e: Konva.KonvaEventObject<PointerEvent>) => void
  onDragStartExtra?: () => void
  onDragEndPos?: (e: Konva.KonvaEventObject<DragEvent>) => void
}) {
  const image = useHtmlImage(element.src)
  return (
    <KonvaImage
      id={element.id}
      image={image ?? undefined}
      x={mmToPx(element.x)}
      y={mmToPx(element.y)}
      width={mmToPx(element.w)}
      height={mmToPx(element.h)}
      rotation={element.rotation || 0}
      opacity={opacity}
      draggable={draggable}
      stroke={
        selected
          ? tokenColor('--color-accent', '#D0D0D0')
          : element.src
            ? undefined
            : tokenColor('--color-text-muted', '#9A9A9A')
      }
      strokeWidth={selected || !element.src ? 1.5 : 0}
      dash={element.src ? undefined : [6, 4]}
      onMouseDown={(e) => {
        e.cancelBubble = true
        onSelect(e.evt.shiftKey)
      }}
      onTap={() => onSelect(false)}
      onDragStart={() => {
        onDragStartExtra?.()
      }}
      onContextMenu={onContextMenu}
      onDragEnd={(e) => {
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
      onTransformEnd={(e) => {
        const node = e.target
        const scaleX = node.scaleX()
        const scaleY = node.scaleY()
        node.scaleX(1)
        node.scaleY(1)
        onChange(
          snapPatch(
            {
              x: node.x() / SCREEN_PX_PER_MM,
              y: node.y() / SCREEN_PX_PER_MM,
              w: Math.max(4, (node.width() * scaleX) / SCREEN_PX_PER_MM),
              h: Math.max(4, (node.height() * scaleY) / SCREEN_PX_PER_MM),
              rotation: node.rotation(),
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
}: {
  widthMm: number
  heightMm: number
  zoom: number
}) {
  const labelW = mmToPx(widthMm) * zoom
  const labelH = mmToPx(heightMm) * zoom
  const pxPerMm = SCREEN_PX_PER_MM * zoom

  const topTicks: ReactNode[] = []
  const leftTicks: ReactNode[] = []
  for (let mm = 0; mm <= Math.ceil(widthMm); mm++) {
    const x = STAGE_PAD * zoom + mm * pxPerMm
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
    const y = STAGE_PAD * zoom + mm * pxPerMm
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
        style={{ width: labelW + STAGE_PAD * zoom * 2 }}
        aria-hidden
      >
        {topTicks}
      </div>
      <div
        className="ruler ruler-left"
        style={{ height: labelH + STAGE_PAD * zoom * 2 }}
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
  onEditFocus,
  onUpdateElement,
  onUpdateElements,
  onActivate,
  onCanvasMenu,
  onDeleteSelected,
}: Props) {
  const trRef = useRef<Konva.Transformer>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const multiDragStart = useRef<Map<string, { x: number; y: number }> | null>(
    null,
  )
  const [dragging, setDragging] = useState(false)
  /** Inline value editor only after double-click — single click stays free for drag. */
  const [valueEditId, setValueEditId] = useState<string | null>(null)
  const [fitZoom, setFitZoom] = useState(1)
  const selectedId = selectedIds[selectedIds.length - 1] ?? null
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const width = mmToPx(doc.size.w)
  const height = mmToPx(doc.size.h)
  const baseStageW = width + STAGE_PAD * 2
  const baseStageH = height + STAGE_PAD * 2

  // Drop the overlay when the selection leaves that object.
  useEffect(() => {
    if (valueEditId && !selectedIds.includes(valueEditId)) {
      setValueEditId(null)
    }
  }, [selectedIds, valueEditId])

  useEffect(() => {
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setValueEditId(null)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [])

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

  const keepTransformRatio = useMemo(() => {
    if (!selectedEl || selectedEl.type !== 'barcode') return false
    return isSquareBarcodeSymbology(selectedEl.symbology)
  }, [selectedEl])

  const inlineTarget =
    editable &&
    !dragging &&
    valueEditId &&
    selectedIds.length === 1 &&
    selectedEl &&
    selectedEl.id === valueEditId &&
    (selectedEl.type === 'text' || selectedEl.type === 'barcode')
      ? (selectedEl as ValueElement)
      : null

  useEffect(() => {
    const stage = stageRef.current
    const tr = trRef.current
    if (!stage || !tr) return
    if (!selectedIds.length || !editable) {
      tr.nodes([])
      tr.getLayer()?.batchDraw()
      return
    }
    const nodes = selectedIds
      .map((id) => stage.findOne(`#${id}`))
      .filter((n): n is Konva.Node => Boolean(n))
    tr.nodes(nodes)
    tr.getLayer()?.batchDraw()
  }, [selectedIds, doc.elements, z, editable])

  function pointerToMm(clientX: number, clientY: number): { xMm: number; yMm: number } {
    const stage = stageRef.current
    if (!stage) return { xMm: doc.size.w / 2, yMm: doc.size.h / 2 }
    const rect = stage.container().getBoundingClientRect()
    const xPx = (clientX - rect.left) / z - STAGE_PAD
    const yPx = (clientY - rect.top) / z - STAGE_PAD
    return {
      xMm: xPx / SCREEN_PX_PER_MM,
      yMm: yPx / SCREEN_PX_PER_MM,
    }
  }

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

  function applyPos(id: string, e: Konva.KonvaEventObject<DragEvent>) {
    const start = multiDragStart.current
    const newX = e.target.x() / SCREEN_PX_PER_MM
    const newY = e.target.y() / SCREEN_PX_PER_MM
    if (start && start.has(id) && onUpdateElements) {
      const origin = start.get(id)!
      const dx = newX - origin.x
      const dy = newY - origin.y
      const patches = [...start.entries()].map(([sid, pos]) => ({
        id: sid,
        patch: snapPatch({ x: pos.x + dx, y: pos.y + dy }, snapMm),
      }))
      multiDragStart.current = null
      onUpdateElements(patches)
      return
    }
    multiDragStart.current = null
    onUpdateElement(
      id,
      snapPatch({ x: newX, y: newY }, snapMm),
    )
  }

  function selectShape(
    id: string,
    e?: Konva.KonvaEventObject<MouseEvent | Event>,
  ) {
    if (e) e.cancelBubble = true
    const additive = Boolean(
      e && 'evt' in e && (e.evt as MouseEvent).shiftKey,
    )
    onSelect(id, { additive })
  }

  function applyTransform(id: string, e: Konva.KonvaEventObject<Event>) {
    const node = e.target
    const scaleX = node.scaleX()
    const scaleY = node.scaleY()
    node.scaleX(1)
    node.scaleY(1)
    onUpdateElement(
      id,
      snapPatch(
        {
          x: node.x() / SCREEN_PX_PER_MM,
          y: node.y() / SCREEN_PX_PER_MM,
          w: Math.max(2, (node.width() * scaleX) / SCREEN_PX_PER_MM),
          h: Math.max(2, (node.height() * scaleY) / SCREEN_PX_PER_MM),
          rotation: node.rotation(),
        },
        snapMm,
      ),
    )
  }

  const zoomPct = useMemo(() => Math.round(z * 100), [z])
  // Always allow free move while designing — no select/edit mode gate.
  const drag = editable !== false

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <div className={`canvas-stage-frame ${showRulers ? 'with-rulers' : ''}`}>
        {showRulers && (
          <MmRulers widthMm={doc.size.w} heightMm={doc.size.h} zoom={z} />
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
            onDragStart={() => setDragging(true)}
            onDragEnd={() => setDragging(false)}
            onContextMenu={(e) => {
              // Empty label / full-bleed outline (listening=false) lands here —
              // hit-test so boxes still get Delete in the menu.
              if (e.target === e.target.getStage()) {
                handleContextMenu(e, null)
              }
            }}
          >
            <Layer x={STAGE_PAD} y={STAGE_PAD}>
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

              {showGrid && (
                <GridLines widthMm={doc.size.w} heightMm={doc.size.h} stepMm={1} />
              )}

              {orderedElements.map((el) => {
                const opacity = isElementVisible(el, previewData) ? 1 : 0.35
                if (el.type === 'text' || el.type === 'datetime') {
                  const display =
                    el.type === 'datetime'
                      ? resolveDateTime(el, previewData)
                      : resolveTemplate(el.value, previewData)
                  const fitSize =
                    el.autoFit
                      ? autoFitFontSize({
                          text: display,
                          maxW: el.w,
                          maxH: el.h,
                          preferred: el.fontSize,
                          minSize: el.minFontSize ?? 1.2,
                          bold: el.bold,
                        })
                      : el.fontSize
                  const isSel = selectedSet.has(el.id)
                  // Group + invisible hit box: Konva Text only hits painted
                  // glyphs, so sparse / small imported text was nearly undraggable.
                  return (
                    <Group
                      key={el.id}
                      id={el.id}
                      x={mmToPx(el.x)}
                      y={mmToPx(el.y)}
                      rotation={el.rotation || 0}
                      opacity={opacity}
                      draggable={drag}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onTap={() => selectShape(el.id)}
                      onDragStart={() => {
                        if (!selectedSet.has(el.id)) onSelect(el.id)
                        beginMultiDrag(el.id)
                      }}
                      onDblClick={() => {
                        if (el.type === 'text') {
                          setValueEditId(el.id)
                          onEditFocus?.(el.id)
                        } else {
                          onActivate?.(el.id)
                        }
                      }}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => applyPos(el.id, e)}
                      onTransformEnd={(e) => applyTransform(el.id, e)}
                    >
                      <Rect
                        width={mmToPx(el.w)}
                        height={Math.max(mmToPx(el.h), mmToPx(fitSize) * 1.2)}
                        fill="rgba(0,0,0,0.001)"
                        stroke={
                          isSel
                            ? tokenColor('--color-accent', '#D0D0D0')
                            : undefined
                        }
                        strokeWidth={isSel ? 1.5 : 0}
                      />
                      <Text
                        width={mmToPx(el.w)}
                        height={mmToPx(el.h)}
                        text={display}
                        fontSize={mmToPx(fitSize)}
                        fontFamily={el.fontFamily}
                        fontStyle={textFontStyle(el.bold, el.italic)}
                        textDecoration={el.underline ? 'underline' : ''}
                        fill={el.color || '#0B1F1A'}
                        align={el.align || 'left'}
                        listening={false}
                      />
                    </Group>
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
                      x={mmToPx(el.x)}
                      y={mmToPx(el.y)}
                      width={mmToPx(el.w)}
                      height={mmToPx(el.h)}
                      fill={
                        el.fill === 'transparent' || !el.fill
                          ? undefined
                          : el.fill
                      }
                      stroke={
                        isSel
                          ? tokenColor('--color-accent', '#D0D0D0')
                          : el.stroke || '#0B1F1A'
                      }
                      strokeWidth={mmToPx(
                        isSel ? Math.max(el.strokeWidth ?? 0.3, 0.5) : (el.strokeWidth ?? 0.3),
                      )}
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
                      onDragStart={() => {
                        if (!selectedSet.has(el.id)) onSelect(el.id)
                        beginMultiDrag(el.id)
                      }}
                      onDblClick={() => onActivate?.(el.id)}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => applyPos(el.id, e)}
                      onTransformEnd={(e) => applyTransform(el.id, e)}
                    />
                  )
                }

                if (el.type === 'line') {
                  return (
                    <Line
                      key={el.id}
                      id={el.id}
                      points={[0, 0, mmToPx(el.w), 0]}
                      x={mmToPx(el.x)}
                      y={mmToPx(el.y)}
                      stroke={
                        selectedSet.has(el.id)
                          ? tokenColor('--color-accent', '#D0D0D0')
                          : el.stroke || '#0B1F1A'
                      }
                      strokeWidth={mmToPx(el.strokeWidth ?? 0.4)}
                      opacity={opacity}
                      draggable={drag}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onTap={() => selectShape(el.id)}
                      onDragStart={() => {
                        if (!selectedSet.has(el.id)) onSelect(el.id)
                        beginMultiDrag(el.id)
                      }}
                      onDblClick={() => onActivate?.(el.id)}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => applyPos(el.id, e)}
                      onTransformEnd={(e) => applyTransform(el.id, e)}
                    />
                  )
                }

                if (el.type === 'barcode') {
                  return (
                    <BarcodeImage
                      key={el.id}
                      element={el}
                      data={previewData}
                      selected={selectedSet.has(el.id)}
                      opacity={opacity}
                      draggable={drag}
                      onSelect={(additive) =>
                        onSelect(el.id, { additive })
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
                        onUpdateElement(el.id, snapPatch(patch, snapMm))
                      }
                      onDragStartExtra={() => {
                        if (!selectedSet.has(el.id)) onSelect(el.id)
                        beginMultiDrag(el.id)
                      }}
                      onDragEndPos={(e) => applyPos(el.id, e)}
                    />
                  )
                }

                if (el.type === 'image') {
                  return (
                    <ImageNode
                      key={el.id}
                      element={el}
                      selected={selectedSet.has(el.id)}
                      opacity={opacity}
                      snapMm={snapMm}
                      draggable={drag}
                      onSelect={(additive) =>
                        onSelect(el.id, { additive })
                      }
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onChange={(patch) => onUpdateElement(el.id, patch)}
                      onDragStartExtra={() => {
                        if (!selectedSet.has(el.id)) onSelect(el.id)
                        beginMultiDrag(el.id)
                      }}
                      onDragEndPos={(e) => applyPos(el.id, e)}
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
                  return (
                    <Group
                      key={el.id}
                      id={el.id}
                      x={mmToPx(el.x)}
                      y={mmToPx(el.y)}
                      opacity={opacity}
                      draggable={drag}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onTap={() => selectShape(el.id)}
                      onDragStart={() => {
                        if (!selectedSet.has(el.id)) onSelect(el.id)
                        beginMultiDrag(el.id)
                      }}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => applyPos(el.id, e)}
                      onTransformEnd={(e) => applyTransform(el.id, e)}
                    >
                      <Rect
                        width={mmToPx(el.w)}
                        height={mmToPx(el.h)}
                        fill="#fff"
                        stroke={el.stroke || '#0B1F1A'}
                        strokeWidth={mmToPx(el.strokeWidth ?? 0.25)}
                      />
                      {cells}
                    </Group>
                  )
                }

                if (el.type === 'rfid') {
                  return (
                    <Group
                      key={el.id}
                      id={el.id}
                      x={mmToPx(el.x)}
                      y={mmToPx(el.y)}
                      opacity={opacity}
                      draggable={drag}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onTap={() => selectShape(el.id)}
                      onDragStart={() => {
                        if (!selectedSet.has(el.id)) onSelect(el.id)
                        beginMultiDrag(el.id)
                      }}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => applyPos(el.id, e)}
                      onTransformEnd={(e) => applyTransform(el.id, e)}
                    >
                      <Rect
                        width={mmToPx(el.w)}
                        height={mmToPx(el.h)}
                        fill="#f5f5f5"
                        stroke="#0B1F1A"
                        strokeWidth={mmToPx(0.35)}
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

              {editable && (
                <Transformer
                  ref={trRef}
                  rotateEnabled
                  keepRatio={keepTransformRatio}
                  enabledAnchors={
                    keepTransformRatio
                      ? [
                          'top-left',
                          'top-right',
                          'bottom-left',
                          'bottom-right',
                        ]
                      : undefined
                  }
                  boundBoxFunc={(oldBox, newBox) => {
                    if (newBox.width < 8 || newBox.height < 8) return oldBox
                    return newBox
                  }}
                />
              )}
            </Layer>
          </Stage>
          {inlineTarget && (
            <InlineEditor
              key={inlineTarget.id}
              element={inlineTarget}
              previewData={previewData}
              z={z}
              stageW={stageW}
              stageH={stageH}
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
        {editable ? 'drag to move · double-click to edit' : 'select'} · right-click to
        add
      </div>
    </div>
  )
}

