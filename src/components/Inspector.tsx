import { useState } from 'react'
import type {
  BarcodeElement,
  ImageElement,
  LabelDocument,
  LabelElement,
  LineElement,
  RectElement,
  TextElement,
} from '../types/label'
import { applyStockSize, rotateLabelOrientation } from '../lib/applyStock'
import {
  FONT_FAMILIES,
  FONT_FAMILY_LABELS,
  labelForSymbology,
} from '../lib/barcodeCatalog'
import {
  formatStockOption,
  inchToMm,
  matchStockId,
  mmToInch,
  stocksGrouped,
} from '../lib/zebraStocks'

type Props = {
  doc: LabelDocument
  selected: LabelElement | null
  onDocChange: (patch: Partial<LabelDocument>) => void
  /** Full document replace (stock apply / rotate). */
  onReplaceDoc: (next: LabelDocument) => void
  onElementChange: (id: string, patch: Partial<LabelElement>) => void
  onSampleDataChange: (key: string, value: string) => void
  onDeleteSelected: () => void
  onOpenBarcodePicker: () => void
}

export function Inspector({
  doc,
  selected,
  onDocChange,
  onReplaceDoc,
  onElementChange,
  onSampleDataChange,
  onDeleteSelected,
  onOpenBarcodePicker,
}: Props) {
  const stockId = doc.stockId ?? matchStockId(doc.size.w, doc.size.h)
  const groups = stocksGrouped()
  const [newSampleKey, setNewSampleKey] = useState('')

  function setCustomSize(w: number, h: number) {
    onDocChange({
      size: { w: Math.max(1, w), h: Math.max(1, h) },
      stockId: 'custom',
    })
  }

  function patchSelected(patch: Partial<LabelElement>) {
    if (!selected) return
    onElementChange(selected.id, patch)
  }

  function addSampleKey() {
    const key = newSampleKey.trim().replace(/\s+/g, '_')
    if (!key) return
    if (key in doc.sampleData) {
      setNewSampleKey('')
      return
    }
    onDocChange({
      sampleData: { ...doc.sampleData, [key]: '' },
    })
    setNewSampleKey('')
  }

  return (
    <aside className="panel inspector">
      <section>
        <h2>Label size</h2>
        <label className="field-stack">
          Zebra stock preset
          <select
            className="select"
            value={stockId}
            onChange={(e) => {
              const id = e.target.value
              if (id === 'custom') {
                onDocChange({ stockId: 'custom' })
                return
              }
              onReplaceDoc(applyStockSize(doc, id))
            }}
          >
            {groups.map((g) => (
              <optgroup key={g.category} label={g.label}>
                {g.stocks.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatStockOption(s)}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value="custom">Custom size…</option>
          </select>
        </label>
        <p className="hint">
          {mmToInch(doc.size.w)}″ × {mmToInch(doc.size.h)}″ · {doc.size.w} ×{' '}
          {doc.size.h} mm
        </p>
        <div className="row2">
          <label className="field-stack">
            Width (mm)
            <input
              className="input"
              type="number"
              step="0.1"
              min={1}
              value={doc.size.w}
              onChange={(e) =>
                setCustomSize(Number(e.target.value) || 1, doc.size.h)
              }
            />
          </label>
          <label className="field-stack">
            Height (mm)
            <input
              className="input"
              type="number"
              step="0.1"
              min={1}
              value={doc.size.h}
              onChange={(e) =>
                setCustomSize(doc.size.w, Number(e.target.value) || 1)
              }
            />
          </label>
        </div>
        <div className="row2">
          <label className="field-stack">
            Width (in)
            <input
              className="input"
              type="number"
              step="0.125"
              min={0.25}
              value={mmToInch(doc.size.w)}
              onChange={(e) => {
                const inches = Number(e.target.value) || 0.25
                setCustomSize(inchToMm(inches), doc.size.h)
              }}
            />
          </label>
          <label className="field-stack">
            Height (in)
            <input
              className="input"
              type="number"
              step="0.125"
              min={0.25}
              value={mmToInch(doc.size.h)}
              onChange={(e) => {
                const inches = Number(e.target.value) || 0.25
                setCustomSize(doc.size.w, inchToMm(inches))
              }}
            />
          </label>
        </div>
        <div className="stack-btns">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => onReplaceDoc(rotateLabelOrientation(doc))}
          >
            Swap W ↔ H (rotate orientation)
          </button>
        </div>
      </section>

      <section>
        <h2>Label</h2>
        <label className="field-stack">
          Name
          <input
            className="input"
            value={doc.name}
            onChange={(e) => onDocChange({ name: e.target.value })}
          />
        </label>
        <label className="field-stack">
          DPI (203 for most Zebras)
          <select
            className="select"
            value={doc.dpi}
            onChange={(e) => onDocChange({ dpi: Number(e.target.value) })}
          >
            <option value={203}>203</option>
            <option value={300}>300</option>
            <option value={600}>600</option>
          </select>
        </label>
      </section>

      <section>
        <h2>Sample data</h2>
        <p className="hint">Defaults merged under CSV / Excel columns.</p>
        {Object.entries(doc.sampleData).map(([key, value]) => (
          <label className="field-stack" key={key}>
            {key}
            <input
              className="input"
              value={value}
              onChange={(e) => onSampleDataChange(key, e.target.value)}
            />
          </label>
        ))}
        <div className="row2">
          <label className="field-stack">
            Add field
            <input
              className="input"
              value={newSampleKey}
              placeholder="lot"
              onChange={(e) => setNewSampleKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addSampleKey()
                }
              }}
            />
          </label>
          <div className="field-stack">
            <span>&nbsp;</span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={addSampleKey}
            >
              Add
            </button>
          </div>
        </div>
      </section>

      <section>
        <h2>Selected</h2>
        {!selected && <p className="hint">Click an element on the label.</p>}

        {selected && (
          <>
            <p className="hint">
              Type: <strong>{selected.type}</strong>
            </p>
            <div className="row2">
              <label className="field-stack">
                X (mm)
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  value={round1(selected.x)}
                  onChange={(e) =>
                    patchSelected({ x: Number(e.target.value) || 0 })
                  }
                />
              </label>
              <label className="field-stack">
                Y (mm)
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  value={round1(selected.y)}
                  onChange={(e) =>
                    patchSelected({ y: Number(e.target.value) || 0 })
                  }
                />
              </label>
            </div>
            <div className="row2">
              <label className="field-stack">
                W (mm)
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min={0.5}
                  value={round1(selected.w)}
                  onChange={(e) =>
                    patchSelected({
                      w: Math.max(0.5, Number(e.target.value) || 0.5),
                    })
                  }
                />
              </label>
              <label className="field-stack">
                H (mm)
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min={0.5}
                  value={round1(selected.h)}
                  onChange={(e) =>
                    patchSelected({
                      h: Math.max(0.5, Number(e.target.value) || 0.5),
                    })
                  }
                />
              </label>
            </div>
            <label className="field-stack">
              Rotation (°)
              <input
                className="input"
                type="number"
                step="1"
                value={round1(selected.rotation || 0)}
                onChange={(e) =>
                  patchSelected({ rotation: Number(e.target.value) || 0 })
                }
              />
            </label>
          </>
        )}

        {selected?.type === 'text' && (
          <>
            <label className="field-stack">
              Text
              <textarea
                className="textarea"
                rows={3}
                value={(selected as TextElement).value}
                onChange={(e) =>
                  onElementChange(selected.id, { value: e.target.value })
                }
              />
            </label>
            <label className="field-stack">
              Font
              <select
                className="select"
                value={resolveFontFamily((selected as TextElement).fontFamily)}
                onChange={(e) =>
                  onElementChange(selected.id, { fontFamily: e.target.value })
                }
              >
                {FONT_FAMILIES.map((f) => (
                  <option key={f} value={f}>
                    {FONT_FAMILY_LABELS[f]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-stack">
              Font size (mm)
              <input
                className="input"
                type="number"
                step="0.1"
                value={(selected as TextElement).fontSize}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    fontSize: Number(e.target.value) || 1,
                  })
                }
              />
            </label>
            <label className="field-stack">
              Align
              <select
                className="select"
                value={(selected as TextElement).align || 'left'}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    align: e.target.value as TextElement['align'],
                  })
                }
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
            <div className="row2">
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean((selected as TextElement).bold)}
                  onChange={(e) =>
                    onElementChange(selected.id, { bold: e.target.checked })
                  }
                />
                Bold
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean((selected as TextElement).italic)}
                  onChange={(e) =>
                    onElementChange(selected.id, { italic: e.target.checked })
                  }
                />
                Italic
              </label>
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={Boolean((selected as TextElement).underline)}
                onChange={(e) =>
                  onElementChange(selected.id, { underline: e.target.checked })
                }
              />
              Underline
            </label>
          </>
        )}

        {selected?.type === 'barcode' && (
          <>
            <label className="field-stack">
              Value
              <input
                className="input"
                value={(selected as BarcodeElement).value}
                onChange={(e) =>
                  onElementChange(selected.id, { value: e.target.value })
                }
              />
            </label>
            <p className="hint">
              Symbology:{' '}
              <strong>
                {labelForSymbology((selected as BarcodeElement).symbology)}
              </strong>{' '}
              ({(selected as BarcodeElement).symbology})
            </p>
            <div className="stack-btns">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenBarcodePicker}
              >
                Select Bar Code…
              </button>
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={Boolean((selected as BarcodeElement).humanReadable)}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    humanReadable: e.target.checked,
                  })
                }
              />
              Human-readable text
            </label>
          </>
        )}

        {selected?.type === 'image' && (
          <>
            <p className="hint">
              {(selected as ImageElement).name || 'Image'} — PNG/JPG, embedded
              in template JSON.
            </p>
            <label className="btn btn-outline file-btn wide">
              Upload image
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  const reader = new FileReader()
                  reader.onload = () => {
                    onElementChange(selected.id, {
                      src: String(reader.result),
                      name: file.name,
                    })
                  }
                  reader.readAsDataURL(file)
                  e.target.value = ''
                }}
              />
            </label>
          </>
        )}

        {selected?.type === 'rect' && (
          <>
            <label className="field-stack">
              Stroke width (mm)
              <input
                className="input"
                type="number"
                step="0.05"
                min={0.05}
                value={(selected as RectElement).strokeWidth ?? 0.3}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    strokeWidth: Math.max(0.05, Number(e.target.value) || 0.3),
                  })
                }
              />
            </label>
            <label className="field-stack">
              Stroke
              <input
                className="input"
                value={(selected as RectElement).stroke || '#0B1F1A'}
                onChange={(e) =>
                  onElementChange(selected.id, { stroke: e.target.value })
                }
              />
            </label>
            <label className="field-stack">
              Fill (empty = none)
              <input
                className="input"
                value={
                  (selected as RectElement).fill === 'transparent'
                    ? ''
                    : (selected as RectElement).fill || ''
                }
                placeholder="transparent"
                onChange={(e) =>
                  onElementChange(selected.id, {
                    fill: e.target.value.trim() || 'transparent',
                  })
                }
              />
            </label>
          </>
        )}

        {selected?.type === 'line' && (
          <>
            <label className="field-stack">
              Length = W (mm)
              <input
                className="input"
                type="number"
                step="0.1"
                min={0.5}
                value={round1(selected.w)}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    w: Math.max(0.5, Number(e.target.value) || 0.5),
                  })
                }
              />
            </label>
            <label className="field-stack">
              Stroke width (mm)
              <input
                className="input"
                type="number"
                step="0.05"
                min={0.05}
                value={(selected as LineElement).strokeWidth ?? 0.4}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    strokeWidth: Math.max(0.05, Number(e.target.value) || 0.4),
                  })
                }
              />
            </label>
            <label className="field-stack">
              Stroke
              <input
                className="input"
                value={(selected as LineElement).stroke || '#0B1F1A'}
                onChange={(e) =>
                  onElementChange(selected.id, { stroke: e.target.value })
                }
              />
            </label>
          </>
        )}

        {selected && (
          <button
            type="button"
            className="btn btn-destructive"
            onClick={onDeleteSelected}
          >
            Delete element
          </button>
        )}
      </section>
    </aside>
  )
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function resolveFontFamily(family: string): string {
  return (FONT_FAMILIES as readonly string[]).includes(family)
    ? family
    : FONT_FAMILIES[0]
}
