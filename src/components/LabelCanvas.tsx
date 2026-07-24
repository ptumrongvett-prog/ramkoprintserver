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
import { mmToPx, SCREEN_PX_PER_MM } from '../lib/units'
import { resolveTemplate } from '../lib/resolve'
import { tokenColor } from '../lib/theme'
import { BarcodeImage } from './BarcodeImage'

const STAGE_PAD = 20

type Props = {
  doc: LabelDocument
  previewData: DataRow
  selectedId: string | null
  snapMm?: number
  showGrid?: boolean
  showRulers?: boolean
  /** 0.5–4.0 (50%–400%) */
  zoom?: number
  onSelect: (id: string | null) => void
  onUpdateElement: (id: string, patch: Partial<LabelElement>) => void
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
  onSelect,
  onChange,
}: {
  element: ImageElement
  selected: boolean
  snapMm: number
  onSelect: () => void
  onChange: (patch: Partial<ImageElement>) => void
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
      draggable
      stroke={
        selected
          ? tokenColor('--color-accent', '#D0D0D0')
          : element.src
            ? undefined
            : tokenColor('--color-text-muted', '#9A9A9A')
      }
      strokeWidth={selected || !element.src ? 1.5 : 0}
      dash={element.src ? undefined : [6, 4]}
      onClick={onSelect}
      onTap={onSelect}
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
  onSelect,
  onUpdateElement,
}: Props) {
  const trRef = useRef<Konva.Transformer>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const width = mmToPx(doc.size.w)
  const height = mmToPx(doc.size.h)
  const z = Math.min(4, Math.max(0.5, zoom))

  const stageW = (width + STAGE_PAD * 2) * z
  const stageH = (height + STAGE_PAD * 2) * z

  useEffect(() => {
    const stage = stageRef.current
    const tr = trRef.current
    if (!stage || !tr) return
    if (!selectedId) {
      tr.nodes([])
      tr.getLayer()?.batchDraw()
      return
    }
    const node = stage.findOne(`#${selectedId}`)
    if (node) {
      tr.nodes([node])
      tr.getLayer()?.batchDraw()
    }
  }, [selectedId, doc.elements, z])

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

              {doc.elements.map((el) => {
                if (el.type === 'text') {
                  return (
                    <Text
                      key={el.id}
                      id={el.id}
                      x={mmToPx(el.x)}
                      y={mmToPx(el.y)}
                      width={mmToPx(el.w)}
                      height={mmToPx(el.h)}
                      text={resolveTemplate(el.value, previewData)}
                      fontSize={mmToPx(el.fontSize)}
                      fontFamily={el.fontFamily}
                      fontStyle={textFontStyle(el.bold, el.italic)}
                      textDecoration={el.underline ? 'underline' : ''}
                      fill={el.color || '#0B1F1A'}
                      align={el.align || 'left'}
                      draggable
                      onClick={() => onSelect(el.id)}
                      onTap={() => onSelect(el.id)}
                      onDragEnd={(e) => applyPos(el.id, e)}
                      onTransformEnd={(e) => applyTransform(el.id, e)}
                    />
                  )
                }

                if (el.type === 'rect') {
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
                      draggable
                      onClick={() => onSelect(el.id)}
                      onTap={() => onSelect(el.id)}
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
                      draggable
                      onClick={() => onSelect(el.id)}
                      onTap={() => onSelect(el.id)}
                      onDragEnd={(e) => applyPos(el.id, e)}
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
                      onSelect={() => onSelect(el.id)}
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
                      onSelect={() => onSelect(el.id)}
                      onChange={(patch) => onUpdateElement(el.id, patch)}
                    />
                  )
                }

                return null
              })}

              <Transformer
                ref={trRef}
                rotateEnabled
                boundBoxFunc={(oldBox, newBox) => {
                  if (newBox.width < 8 || newBox.height < 8) return oldBox
                  return newBox
                }}
              />
            </Layer>
          </Stage>
        </div>
      </div>
      <div className="canvas-meta">
        {doc.size.w.toFixed(1)} × {doc.size.h.toFixed(1)} mm · {doc.dpi} DPI ·{' '}
        {zoomPct}%
        {snapMm > 0 ? ` · snap ${snapMm} mm` : ''}
        {showRulers ? ' · rulers' : ''} · live preview of selected batch row
      </div>
    </div>
  )
}

