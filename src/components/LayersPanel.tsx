import type { ElementType, LabelElement } from '../types/label'
import { labelForSymbology } from '../lib/barcodeCatalog'

type Props = {
  elements: LabelElement[]
  selectedId: string | null
  onSelect: (id: string) => void
  onAddBarcode: () => void
  onAdd: (type: ElementType) => void
}

function layerLabel(el: LabelElement): string {
  switch (el.type) {
    case 'barcode':
      return labelForSymbology(el.symbology)
    case 'text':
      return el.value.slice(0, 28) || 'Text'
    case 'datetime':
      return `Date · ${el.format}`
    case 'image':
      return el.name || 'Image'
    case 'rect':
      return 'Box'
    case 'line':
      return 'Line'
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

/** Click any object on the label to select & edit it. */
export function LayersPanel({
  elements,
  selectedId,
  onSelect,
  onAddBarcode,
  onAdd,
}: Props) {
  const ordered = [...elements].reverse()

  return (
    <section className="layers-panel">
      <h2>On this label</h2>
      <p className="hint">Click a row to select it — edit on the right.</p>

      <div className="stack-btns">
        <button
          type="button"
          className="btn btn-primary"
          onClick={onAddBarcode}
        >
          + Add barcode
        </button>
      </div>
      <div className="add-row">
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
              className={`layer-item${selectedId === el.id ? ' is-active' : ''}`}
              onClick={() => onSelect(el.id)}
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
