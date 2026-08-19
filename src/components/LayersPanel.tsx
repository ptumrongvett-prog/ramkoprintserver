import type { ElementType, LabelElement } from '../types/label'
import { labelForSymbology } from '../lib/barcodeCatalog'

type Props = {
  elements: LabelElement[]
  selectedIds: string[]
  onSelect: (id: string, opts?: { additive?: boolean }) => void
  onAddBarcode: () => void
  onAdd: (type: ElementType) => void
}

function layerLabel(el: LabelElement): string {
  const tag = el.refName ? `[${el.refName}] ` : ''
  const hide = el.hideOnPrint ? ' (no print) ' : ''
  switch (el.type) {
    case 'barcode':
      return `${tag}${hide}${labelForSymbology(el.symbology)}`
    case 'text':
      return `${tag}${hide}${el.value.slice(0, 28) || 'Text'}`
    case 'datetime':
      return `${tag}${hide}Date · ${el.format}`
    case 'image':
      return `${tag}${hide}${el.name || 'Image'}`
    case 'rect':
      return `${tag}${hide}Box`
    case 'line':
      return `${tag}${hide}Line`
    case 'table':
      return `${tag}${hide}Table · ${el.columns.slice(0, 24)}`
    case 'rfid':
      return `${tag}${hide}RFID · ${el.value.slice(0, 20)}`
  }
}

function layerKind(el: LabelElement): string {
  switch (el.type) {
    case 'barcode':
      return 'Barcode'
    case 'datetime':
      return 'Date'
    case 'rect':
      return 'Box'
    default:
      return el.type.charAt(0).toUpperCase() + el.type.slice(1)
  }
}

/** Click any object on the label to select & edit it. Shift+click adds to selection. */
export function LayersPanel({
  elements,
  selectedIds,
  onSelect,
  onAddBarcode,
  onAdd,
}: Props) {
  const ordered = [...elements].reverse()
  const selectedSet = new Set(selectedIds)

  return (
    <section className="layers-panel">
      <h2>On this label</h2>
      <p className="hint">
        Click to select · Shift+click to multi-select · edit on the right.
      </p>

      <div className="add-row">
        <button
          type="button"
          className="mini-btn mini-btn-primary"
          onClick={onAddBarcode}
          title="Add Code 128 barcode on the label"
        >
          Barcode
        </button>
        <button type="button" className="mini-btn" onClick={() => onAdd('text')}>
          Text
        </button>
        <button type="button" className="mini-btn" onClick={() => onAdd('rect')}>
          Box
        </button>
        <button type="button" className="mini-btn" onClick={() => onAdd('line')}>
          Line
        </button>
        <button
          type="button"
          className="mini-btn"
          onClick={() => onAdd('image')}
        >
          Image
        </button>
        <button
          type="button"
          className="mini-btn"
          onClick={() => onAdd('datetime')}
        >
          Date
        </button>
      </div>

      {!ordered.length && (
        <p className="hint">Empty label — add a barcode to start.</p>
      )}

      <ul className="layer-list">
        {ordered.map((el) => (
          <li key={el.id}>
            <button
              type="button"
              className={`layer-item${selectedSet.has(el.id) ? ' is-active' : ''}`}
              onClick={(e) =>
                onSelect(el.id, { additive: e.shiftKey })
              }
            >
              <span className="layer-kind">{layerKind(el)}</span>
              <span className="layer-label">{layerLabel(el)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
