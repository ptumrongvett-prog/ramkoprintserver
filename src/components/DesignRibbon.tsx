import type { ReactNode } from 'react'
import type { ElementType } from '../types/label'
import type { AlignMode, ZOrderMode } from '../lib/align'
import type { DocHistory } from '../lib/history'
import { canRedo, canUndo } from '../lib/history'

type Props = {
  history: DocHistory
  hasSelection: boolean
  snapOn: boolean
  gridOn: boolean
  rulersOn: boolean
  zoomPct: number
  zoomMin: boolean
  zoomMax: boolean
  busy: boolean
  onUndo: () => void
  onRedo: () => void
  onAlign: (mode: AlignMode) => void
  onRotate90: () => void
  onZOrder: (mode: ZOrderMode) => void
  onSnap: () => void
  onGrid: () => void
  onRulers: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onZoomIn: () => void
  onSave: () => void
  onLoad: (file: File) => void
  onExportPng: () => void
  onExportPdf: () => void
  onNewFromTemplate: () => void
}

function Icon({ children, label }: { children: ReactNode; label: string }) {
  return (
    <span className="rib-icon" aria-hidden title={label}>
      {children}
    </span>
  )
}

/** Compact geometric icons — align / arrange (BarTender-style). */
const I = {
  alignLeft: (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <path
        fill="currentColor"
        d="M1.5 1.5h1.5v13H1.5zm3.5 2h9v2h-9zm0 4h6v2H5zm0 4h9v2H5z"
      />
    </svg>
  ),
  alignCenter: (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <path
        fill="currentColor"
        d="M7.25 1.5h1.5v13h-1.5zM3 3.5h10v2H3zm2 4h6v2H5zm-2 4h10v2H3z"
      />
    </svg>
  ),
  alignRight: (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <path
        fill="currentColor"
        d="M13 1.5h1.5v13H13zM1.5 3.5h9v2h-9zm3 4h6v2h-6zm-3 4h9v2h-9z"
      />
    </svg>
  ),
  alignTop: (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <path
        fill="currentColor"
        d="M1.5 1.5h13v1.5h-13zM3.5 5h2v9h-2zm4 0h2v6h-2zm4 0h2v9h-2z"
      />
    </svg>
  ),
  alignMiddle: (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <path
        fill="currentColor"
        d="M1.5 7.25h13v1.5h-13zM3.5 2h2v12h-2zm4 3h2v6h-2zm4-3h2v12h-2z"
      />
    </svg>
  ),
  alignBottom: (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <path
        fill="currentColor"
        d="M1.5 13h13v1.5h-13zM3.5 2h2v9h-2zm4 3h2v6h-2zm4-3h2v9h-2z"
      />
    </svg>
  ),
  rotate: (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <path
        fill="currentColor"
        d="M8 2a6 6 0 1 1-5.3 3.1l1.3.7A4.5 4.5 0 1 0 8 3.5V2zm0 0V5l2.5-1.5L8 2z"
      />
    </svg>
  ),
}

export function DesignRibbon({
  history,
  hasSelection,
  snapOn,
  gridOn,
  rulersOn,
  zoomPct,
  zoomMin,
  zoomMax,
  busy,
  onUndo,
  onRedo,
  onAlign,
  onRotate90,
  onZOrder,
  onSnap,
  onGrid,
  onRulers,
  onZoomOut,
  onZoomReset,
  onZoomIn,
  onSave,
  onLoad,
  onExportPng,
  onExportPdf,
  onNewFromTemplate,
}: Props) {
  return (
    <div className="ribbon" role="toolbar" aria-label="Design ribbon">
      <div className="ribbon-group">
        <div className="ribbon-group-label">File</div>
        <div className="ribbon-group-body">
          <button
            type="button"
            className="rib-btn"
            onClick={onNewFromTemplate}
            title="New from template"
          >
            <span className="rib-btn-title">New</span>
            <span className="rib-btn-sub">Template</span>
          </button>
          <button type="button" className="rib-btn" onClick={onSave}>
            <span className="rib-btn-title">Save</span>
            <span className="rib-btn-sub">JSON</span>
          </button>
          <label className="rib-btn file-btn">
            <span className="rib-btn-title">Open</span>
            <span className="rib-btn-sub">Template</span>
            <input
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) onLoad(f)
                e.target.value = ''
              }}
            />
          </label>
          <button
            type="button"
            className="rib-btn"
            disabled={busy}
            onClick={onExportPng}
          >
            <span className="rib-btn-title">PNG</span>
            <span className="rib-btn-sub">Export</span>
          </button>
          <button
            type="button"
            className="rib-btn rib-btn-accent"
            disabled={busy}
            onClick={onExportPdf}
          >
            <span className="rib-btn-title">PDF</span>
            <span className="rib-btn-sub">Export</span>
          </button>
        </div>
      </div>

      <div className="ribbon-divider" />

      <div className="ribbon-group">
        <div className="ribbon-group-label">Edit</div>
        <div className="ribbon-group-body">
          <button
            type="button"
            className="rib-btn"
            disabled={!canUndo(history)}
            onClick={onUndo}
            title="Undo ⌘Z"
          >
            <span className="rib-btn-title">Undo</span>
          </button>
          <button
            type="button"
            className="rib-btn"
            disabled={!canRedo(history)}
            onClick={onRedo}
            title="Redo ⌘⇧Z"
          >
            <span className="rib-btn-title">Redo</span>
          </button>
        </div>
      </div>

      <div className="ribbon-divider" />

      <div className="ribbon-group">
        <div className="ribbon-group-label">Arrange</div>
        <div className="ribbon-group-body ribbon-align-grid">
          <button
            type="button"
            className="rib-icon-btn"
            disabled={!hasSelection}
            onClick={() => onAlign('left')}
            title="Align left"
          >
            <Icon label="Left">{I.alignLeft}</Icon>
          </button>
          <button
            type="button"
            className="rib-icon-btn"
            disabled={!hasSelection}
            onClick={() => onAlign('center-h')}
            title="Align center"
          >
            <Icon label="Center">{I.alignCenter}</Icon>
          </button>
          <button
            type="button"
            className="rib-icon-btn"
            disabled={!hasSelection}
            onClick={() => onAlign('right')}
            title="Align right"
          >
            <Icon label="Right">{I.alignRight}</Icon>
          </button>
          <button
            type="button"
            className="rib-icon-btn"
            disabled={!hasSelection}
            onClick={() => onAlign('top')}
            title="Align top"
          >
            <Icon label="Top">{I.alignTop}</Icon>
          </button>
          <button
            type="button"
            className="rib-icon-btn"
            disabled={!hasSelection}
            onClick={() => onAlign('middle')}
            title="Align middle"
          >
            <Icon label="Middle">{I.alignMiddle}</Icon>
          </button>
          <button
            type="button"
            className="rib-icon-btn"
            disabled={!hasSelection}
            onClick={() => onAlign('bottom')}
            title="Align bottom"
          >
            <Icon label="Bottom">{I.alignBottom}</Icon>
          </button>
          <button
            type="button"
            className="rib-icon-btn"
            disabled={!hasSelection}
            onClick={onRotate90}
            title="Rotate 90°"
          >
            <Icon label="Rotate">{I.rotate}</Icon>
          </button>
          <button
            type="button"
            className="rib-btn rib-btn-compact"
            disabled={!hasSelection}
            onClick={() => onZOrder('backward')}
            title="Send backward"
          >
            Back
          </button>
          <button
            type="button"
            className="rib-btn rib-btn-compact"
            disabled={!hasSelection}
            onClick={() => onZOrder('forward')}
            title="Bring forward"
          >
            Fwd
          </button>
          <button
            type="button"
            className="rib-btn rib-btn-compact"
            disabled={!hasSelection}
            onClick={() => onZOrder('back')}
            title="Send to back"
          >
            Bottom
          </button>
          <button
            type="button"
            className="rib-btn rib-btn-compact"
            disabled={!hasSelection}
            onClick={() => onZOrder('front')}
            title="Bring to front"
          >
            Front
          </button>
        </div>
      </div>

      <div className="ribbon-divider" />

      <div className="ribbon-group">
        <div className="ribbon-group-label">View</div>
        <div className="ribbon-group-body">
          <button
            type="button"
            className="rib-btn"
            aria-pressed={snapOn}
            onClick={onSnap}
          >
            <span className="rib-btn-title">Snap</span>
            <span className="rib-btn-sub">{snapOn ? 'On' : 'Off'}</span>
          </button>
          <button
            type="button"
            className="rib-btn"
            aria-pressed={gridOn}
            onClick={onGrid}
          >
            <span className="rib-btn-title">Grid</span>
            <span className="rib-btn-sub">{gridOn ? 'On' : 'Off'}</span>
          </button>
          <button
            type="button"
            className="rib-btn"
            aria-pressed={rulersOn}
            onClick={onRulers}
          >
            <span className="rib-btn-title">Rulers</span>
            <span className="rib-btn-sub">{rulersOn ? 'On' : 'Off'}</span>
          </button>
          <div className="rib-zoom">
            <button
              type="button"
              className="rib-icon-btn"
              disabled={zoomMin}
              onClick={onZoomOut}
              title="Zoom out"
            >
              −
            </button>
            <button
              type="button"
              className="rib-zoom-pct"
              onClick={onZoomReset}
              title="Reset zoom"
            >
              {zoomPct}%
            </button>
            <button
              type="button"
              className="rib-icon-btn"
              disabled={zoomMax}
              onClick={onZoomIn}
              title="Zoom in"
            >
              +
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Left object palette — BarTender-style insert toolbox. */
export function ObjectToolbox({
  onAdd,
}: {
  onAdd: (type: ElementType) => void
}) {
  const items: { type: ElementType; label: string; hint: string }[] = [
    { type: 'text', label: 'Text', hint: 'Static or {{field}}' },
    { type: 'barcode', label: 'Barcode', hint: '1D / 2D / GS1' },
    { type: 'image', label: 'Image', hint: 'Logo / graphic' },
    { type: 'rect', label: 'Box', hint: 'Border / fill' },
    { type: 'line', label: 'Line', hint: 'Divider' },
    { type: 'datetime', label: 'Date/Time', hint: 'Print stamp' },
  ]
  return (
    <section className="toolbox">
      <h2>Insert</h2>
      <p className="hint">Click to add to the label (like BarTender objects).</p>
      <div className="toolbox-grid">
        {items.map((item) => (
          <button
            key={item.type}
            type="button"
            className="toolbox-tile"
            onClick={() => onAdd(item.type)}
          >
            <span className="toolbox-tile-label">{item.label}</span>
            <span className="toolbox-tile-hint">{item.hint}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
