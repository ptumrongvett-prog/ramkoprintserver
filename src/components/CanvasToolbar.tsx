import { canRedo, canUndo, type DocHistory } from '../lib/history'
import type { ElementType } from '../types/label'

type Props = {
  history: DocHistory
  hasClipboard: boolean
  hasSelection: boolean
  selectionLabel?: string
  zoomPct: number
  zoomMin: boolean
  zoomMax: boolean
  snapOn: boolean
  gridOn: boolean
  onUndo: () => void
  onRedo: () => void
  onZoomOut: () => void
  onZoomIn: () => void
  onZoomReset: () => void
  onAddBarcode: () => void
  onAdd: (type: ElementType) => void
  onDuplicate: () => void
  onPaste: () => void
  onDelete: () => void
  onToggleSnap: () => void
  onToggleGrid: () => void
}

/** Single canvas chrome — barcode-first, always editable. */
export function CanvasToolbar({
  history,
  hasClipboard,
  hasSelection,
  selectionLabel,
  zoomPct,
  zoomMin,
  zoomMax,
  snapOn,
  gridOn,
  onUndo,
  onRedo,
  onZoomOut,
  onZoomIn,
  onZoomReset,
  onAddBarcode,
  onAdd,
  onDuplicate,
  onPaste,
  onDelete,
  onToggleSnap,
  onToggleGrid,
}: Props) {
  return (
    <div className="canvas-toolbar" role="toolbar" aria-label="Label tools">
      <div className="toolbar-cluster">
        <button
          type="button"
          className="mini-btn mini-btn-primary"
          onClick={onAddBarcode}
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
      </div>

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
      </div>

      <div className="toolbar-cluster toolbar-end">
        {selectionLabel ? (
          <span className="selection-pill" title="Selected object">
            {selectionLabel}
          </span>
        ) : (
          <span className="selection-pill muted">Click any object to edit</span>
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
      </div>
    </div>
  )
}
