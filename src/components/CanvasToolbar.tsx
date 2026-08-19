import { canRedo, canUndo, type DocHistory } from '../lib/history'
import type { AlignMode } from '../lib/align'
import type { ElementType } from '../types/label'

type Props = {
  history: DocHistory
  hasClipboard: boolean
  hasSelection: boolean
  multiSelect?: boolean
  selectionLabel?: string
  /** Selected image (or clipboard image) can open Smart OCR Convert. */
  canConvertImage?: boolean
  zoomPct: number
  zoomMin: boolean
  zoomMax: boolean
  snapOn: boolean
  gridOn: boolean
  /** Quiet chrome: undo / zoom / selection only — tools live on right-click. */
  compact?: boolean
  onUndo: () => void
  onRedo: () => void
  onZoomOut: () => void
  onZoomIn: () => void
  onZoomReset: () => void
  onAddBarcode: () => void
  onAdd: (type: ElementType) => void
  /** Open symbology picker (optional — barcode still adds like text/box). */
  onPickBarcodeType?: () => void
  /** Open Scan / OCR dialog — places result as text or barcode on the label. */
  onScan?: () => void
  /** Convert selected/clipboard image via Smart OCR checklist. */
  onConvertImage?: () => void
  onCopy?: () => void
  onCut?: () => void
  onDuplicate: () => void
  onPaste: () => void
  onDelete: () => void
  onAlign?: (mode: AlignMode) => void
  onToggleSnap: () => void
  onToggleGrid: () => void
  /** Swap W↔H and rotate objects (portrait ↔ landscape). */
  onRotateOrientation?: () => void
  /** Current label is wider than tall. */
  isLandscape?: boolean
}

/** Single canvas chrome — barcode-first, always editable. */
export function CanvasToolbar({
  history,
  hasClipboard,
  hasSelection,
  multiSelect = false,
  selectionLabel,
  canConvertImage = false,
  zoomPct,
  zoomMin,
  zoomMax,
  snapOn,
  gridOn,
  compact = false,
  onUndo,
  onRedo,
  onZoomOut,
  onZoomIn,
  onZoomReset,
  onAddBarcode,
  onAdd,
  onPickBarcodeType,
  onScan,
  onConvertImage,
  onCopy,
  onCut,
  onDuplicate,
  onPaste,
  onDelete,
  onAlign,
  onToggleSnap,
  onToggleGrid,
  onRotateOrientation,
  isLandscape = false,
}: Props) {
  return (
    <div
      className={`canvas-toolbar${compact ? ' is-compact' : ''}`}
      role="toolbar"
      aria-label="Label tools"
    >
      {!compact && (
        <div className="toolbar-cluster">
          <button
            type="button"
            className="mini-btn mini-btn-primary"
            onClick={onAddBarcode}
            title="Add Code 128 barcode (same as text/box)"
          >
            + Barcode
          </button>
          <button type="button" className="mini-btn" onClick={() => onAdd('text')}>
            + Text
          </button>
          <button type="button" className="mini-btn" onClick={() => onAdd('rect')}>
            + Box
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={() => onAdd('image')}
          >
            + Image
          </button>
          <button type="button" className="mini-btn" onClick={() => onAdd('table')}>
            + Table
          </button>
          <button type="button" className="mini-btn" onClick={() => onAdd('rfid')}>
            + RFID
          </button>
          {onScan && (
            <button
              type="button"
              className="mini-btn"
              onClick={onScan}
              title="Scan a barcode photo — OCR digits if decode fails, then place as text or barcode"
            >
              Scan / OCR…
            </button>
          )}
          {onConvertImage && (
            <button
              type="button"
              className="mini-btn"
              disabled={!canConvertImage}
              onClick={onConvertImage}
              title="Convert a selected or clipboard image with Smart OCR (pick text/barcodes to place)"
            >
              Convert image…
            </button>
          )}
          {onPickBarcodeType && (
            <button
              type="button"
              className="mini-btn"
              onClick={onPickBarcodeType}
              title="Choose barcode / QR symbology"
            >
              Barcode type…
            </button>
          )}
        </div>
      )}

      <div className="toolbar-cluster">
        <div className="undo-group">
          <button
            type="button"
            className="mini-btn"
            disabled={!canUndo(history)}
            onClick={onUndo}
            title="Undo (⌘Z)"
          >
            Undo
          </button>
          <button
            type="button"
            className="mini-btn"
            disabled={!canRedo(history)}
            onClick={onRedo}
            title="Redo (⌘⇧Z)"
          >
            Redo
          </button>
        </div>
        <div className="zoom-group">
          <button
            type="button"
            className="mini-btn"
            disabled={zoomMin}
            onClick={onZoomOut}
          >
            −
          </button>
          <button
            type="button"
            className="zoom-label"
            onClick={onZoomReset}
            title="Reset zoom"
          >
            {zoomPct}%
          </button>
          <button
            type="button"
            className="mini-btn"
            disabled={zoomMax}
            onClick={onZoomIn}
          >
            +
          </button>
        </div>
        {onRotateOrientation && (
          <button
            type="button"
            className="mini-btn"
            onClick={onRotateOrientation}
            title="Swap width ↔ height and rotate objects (portrait ↔ landscape)"
          >
            {isLandscape ? '↕ Portrait' : '↔ Landscape'}
          </button>
        )}
        {!compact && (
          <>
            <button
              type="button"
              className="mini-btn"
              aria-pressed={snapOn}
              onClick={onToggleSnap}
            >
              Snap {snapOn ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              className="mini-btn"
              aria-pressed={gridOn}
              onClick={onToggleGrid}
            >
              Grid {gridOn ? 'On' : 'Off'}
            </button>
          </>
        )}
      </div>

      {!compact && multiSelect && onAlign && (
        <div className="toolbar-cluster" aria-label="Align selection">
          {(
            [
              ['left', 'L', 'Align left'],
              ['center-h', 'C', 'Align centers'],
              ['right', 'R', 'Align right'],
              ['top', 'T', 'Align top'],
              ['middle', 'M', 'Align middle'],
              ['bottom', 'B', 'Align bottom'],
            ] as const
          ).map(([mode, label, title]) => (
            <button
              key={mode}
              type="button"
              className="mini-btn"
              onClick={() => onAlign(mode)}
              title={title}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="toolbar-cluster toolbar-end">
        {selectionLabel ? (
          <span
            className="selection-pill"
            title="Selected object(s). Marquee: drag empty area · ⌘A select all"
          >
            {selectionLabel}
          </span>
        ) : (
          <span
            className="selection-pill muted"
            title="Right-click the canvas for tools · Marquee: drag empty area · ⌘A select all"
          >
            {compact ? 'Right-click for tools' : 'Drag empty · Shift+click · ⌘A'}
          </span>
        )}
        {!compact && (
          <>
            {onCopy && (
              <button
                type="button"
                className="mini-btn"
                disabled={!hasSelection}
                onClick={onCopy}
                title="Copy (⌘C) — works for images and other assets"
              >
                Copy
              </button>
            )}
            {onCut && (
              <button
                type="button"
                className="mini-btn"
                disabled={!hasSelection}
                onClick={onCut}
                title="Cut (⌘X) — copy then delete"
              >
                Cut
              </button>
            )}
            <button
              type="button"
              className="mini-btn"
              disabled={!hasSelection}
              onClick={onDuplicate}
              title="Duplicate (⌘D)"
            >
              Duplicate
            </button>
            <button
              type="button"
              className="mini-btn"
              disabled={!hasClipboard}
              onClick={onPaste}
              title="Paste (⌘V)"
            >
              Paste
            </button>
            <button
              type="button"
              className="mini-btn danger"
              disabled={!hasSelection}
              onClick={onDelete}
              title="Delete (⌫)"
            >
              Delete
            </button>
          </>
        )}
      </div>
    </div>
  )
}
