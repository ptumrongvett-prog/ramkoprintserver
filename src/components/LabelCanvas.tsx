import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Stage,
  Layer,
  Rect,
  Text,
  Line,
  Image as KonvaImage,
  Transformer,
} from 'react-konva'
import type Konva from 'konva'
import type { DataRow, ImageElement, LabelDocument, LabelElement } from '../types/label'
import { snapPatch } from '../lib/align'
import { resolveDateTime } from '../lib/datetime'
import { mmToPx, SCREEN_PX_PER_MM } from '../lib/units'
import { resolveTemplate } from '../lib/resolve'
import { tokenColor } from '../lib/theme'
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
}: {
  element: ValueElement
  previewData: DataRow
  z: number
  stageW: number
  stageH: number
  onChange: (patch: Partial<LabelElement>) => void
  onChangeType?: () => void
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
      style={{ left, top, width }}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="inline-editor-head">
        <span className="inline-editor-label">
          {isBarcode ? 'Barcode / QR data' : 'Text'}
        </span>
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
      </div>
      {element.type === 'text' ? (
        <textarea
          ref={inputRef}
          className="inline-editor-input"
          rows={2}
          value={element.value}
          placeholder="Type or paste text"
          onChange={(e) => onChange({ value: e.target.value })}
        />
      ) : (
        <input
          ref={inputRef}
          className="inline-editor-input"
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
  selectedId: string | null
  snapMm?: number
  showGrid?: boolean
  showRulers?: boolean
  /** 0.5–4.0 (50%–400%) */
  zoom?: number
  /** When false, objects are not draggable. Always true in the designer. */
  editable?: boolean
  onSelect: (id: string | null) => void
  /** Click (not drag) on text/barcode — focus Inspector value field. */
  onEditFocus?: (id: string) => void
  onUpdateElement: (id: string, patch: Partial<LabelElement>) => void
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
  snapMm,
  draggable = true,
  onSelect,
  onChange,
  onContextMenu,
}: {
  element: ImageElement
  selected: boolean
  snapMm: number
  draggable?: boolean
  onSelect: () => void
  onChange: (patch: Partial<ImageElement>) => void
  onContextMenu?: (e: Konva.KonvaEventObject<PointerEvent>) => void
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
        onSelect()
      }}
      onTap={onSelect}
      onDragStart={onSelect}
      onContextMenu={onContextMenu}
      onDragEnd={(e) =>
        onChange(
          snapPatch(
            {
              x: e.target.x() / SCREEN_PX_PER_MM,
              y: e.target.y() / SCREEN_PX_PER_MM,
            },
            snapMm,
          ),
        )
      }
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
  selectedId,
  snapMm = 0,
  showGrid = false,
  showRulers = true,
  zoom = 1,
  editable = true,
  onSelect,
  onEditFocus,
  onUpdateElement,
  onActivate,
  onCanvasMenu,
}: Props) {
  const trRef = useRef<Konva.Transformer>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const [dragging, setDragging] = useState(false)
  const width = mmToPx(doc.size.w)
  const height = mmToPx(doc.size.h)
  const z = Math.min(4, Math.max(0.5, zoom))

  const stageW = (width + STAGE_PAD * 2) * z
  const stageH = (height + STAGE_PAD * 2) * z

  const orderedElements = useMemo(
    () => renderOrder(doc.elements, doc),
    [doc.elements, doc.size],
  )

  const selectedEl = doc.elements.find((e) => e.id === selectedId)

  const keepTransformRatio = useMemo(() => {
    if (!selectedEl || selectedEl.type !== 'barcode') return false
    const s = selectedEl.symbology
    return (
      s === 'qrcode' ||
      s === 'gs1qrcode' ||
      s === 'datamatrix' ||
      s === 'gs1datamatrix' ||
      s === 'hibcdatamatrix'
    )
  }, [selectedEl])

  const inlineTarget =
    editable &&
    !dragging &&
    selectedEl &&
    (selectedEl.type === 'text' || selectedEl.type === 'barcode')
      ? (selectedEl as ValueElement)
      : null

  useEffect(() => {
    const stage = stageRef.current
    const tr = trRef.current
    if (!stage || !tr) return
    if (!selectedId || !editable) {
      tr.nodes([])
      tr.getLayer()?.batchDraw()
      return
    }
    const node = stage.findOne(`#${selectedId}`)
    if (node) {
      tr.nodes([node])
      tr.getLayer()?.batchDraw()
    }
  }, [selectedId, doc.elements, z, editable])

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
    const { xMm, yMm } = pointerToMm(e.evt.clientX, e.evt.clientY)
    if (elementId) onSelect(elementId)
    onCanvasMenu({
      clientX: e.evt.clientX,
      clientY: e.evt.clientY,
      xMm,
      yMm,
      elementId,
    })
  }

  function applyPos(id: string, e: Konva.KonvaEventObject<DragEvent>) {
    onUpdateElement(
      id,
      snapPatch(
        {
          x: e.target.x() / SCREEN_PX_PER_MM,
          y: e.target.y() / SCREEN_PX_PER_MM,
        },
        snapMm,
      ),
    )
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

  function selectShape(
    id: string,
    e?: Konva.KonvaEventObject<MouseEvent | Event>,
  ) {
    if (e) e.cancelBubble = true
    onSelect(id)
  }

  return (
    <div className="canvas-wrap">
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
              if (e.target === e.target.getStage()) onSelect(null)
            }}
            onDragStart={() => setDragging(true)}
            onDragEnd={() => setDragging(false)}
            onContextMenu={(e) => handleContextMenu(e, null)}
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
                if (el.type === 'text' || el.type === 'datetime') {
                  const display =
                    el.type === 'datetime'
                      ? resolveDateTime(el, previewData)
                      : resolveTemplate(el.value, previewData)
                  return (
                    <Text
                      key={el.id}
                      id={el.id}
                      x={mmToPx(el.x)}
                      y={mmToPx(el.y)}
                      width={mmToPx(el.w)}
                      height={mmToPx(el.h)}
                      text={display}
                      fontSize={mmToPx(el.fontSize)}
                      fontFamily={el.fontFamily}
                      fontStyle={textFontStyle(el.bold, el.italic)}
                      textDecoration={el.underline ? 'underline' : ''}
                      fill={el.color || '#0B1F1A'}
                      align={el.align || 'left'}
                      draggable={drag}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onClick={() => {
                        if (el.type === 'text') onEditFocus?.(el.id)
                      }}
                      onTap={() => {
                        selectShape(el.id)
                        if (el.type === 'text') onEditFocus?.(el.id)
                      }}
                      onDragStart={() => onSelect(el.id)}
                      onDblClick={() => onActivate?.(el.id)}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onDragEnd={(e) => applyPos(el.id, e)}
                      onTransformEnd={(e) => applyTransform(el.id, e)}
                    />
                  )
                }

                if (el.type === 'rect') {
                  const outline = isFullBleedBorder(el, doc)
                  const canHit = !outline || selectedId === el.id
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
                      stroke={el.stroke || '#0B1F1A'}
                      strokeWidth={mmToPx(el.strokeWidth ?? 0.3)}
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
                      onDragStart={() => onSelect(el.id)}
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
                      stroke={el.stroke || '#0B1F1A'}
                      strokeWidth={mmToPx(el.strokeWidth ?? 0.4)}
                      draggable={drag}
                      onMouseDown={(e) => selectShape(el.id, e)}
                      onTap={() => selectShape(el.id)}
                      onDragStart={() => onSelect(el.id)}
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
                      selected={selectedId === el.id}
                      draggable={drag}
                      onSelect={() => onSelect(el.id)}
                      onEditFocus={() => onEditFocus?.(el.id)}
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
                    />
                  )
                }

                if (el.type === 'image') {
                  return (
                    <ImageNode
                      key={el.id}
                      element={el}
                      selected={selectedId === el.id}
                      snapMm={snapMm}
                      draggable={drag}
                      onSelect={() => onSelect(el.id)}
                      onContextMenu={(e) => handleContextMenu(e, el.id)}
                      onChange={(patch) => onUpdateElement(el.id, patch)}
                    />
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
            />
          )}
        </div>
      </div>
      <div className="canvas-meta">
        {doc.size.w.toFixed(1)} × {doc.size.h.toFixed(1)} mm · {doc.dpi} DPI ·{' '}
        {zoomPct}%
        {snapMm > 0 ? ` · snap ${snapMm} mm` : ''}
        {showRulers ? ' · rulers' : ''} ·{' '}
        {editable ? 'drag to move · click to edit' : 'select'} · right-click to
        add
      </div>
    </div>
  )
}

