import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  BarcodeElement,
  BarcodeSymbology,
  DateTimeElement,
  ImageElement,
  LabelDocument,
  LabelElement,
  LineElement,
  RectElement,
  TextElement,
} from '../types/label'
import { FontPicker } from './FontPicker'
import { ScanDialog } from './ScanDialog'
import { applyStockSize, reflowDocumentSize, rotateLabelOrientation } from '../lib/applyStock'
import {
  DEFAULT_LABEL_FONT_FAMILY,
  labelForSymbology,
} from '../lib/barcodeCatalog'
import { isSquareBarcodeSymbology } from '../lib/barcode'
import { DATETIME_FORMAT_PRESETS } from '../lib/datetime'
import { issuesForElement, runPreflight } from '../lib/preflight'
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
  /** Bumped when the value field should receive focus (click-to-edit). */
  editFocusKey?: number
  onDocChange: (patch: Partial<LabelDocument>) => void
  onReplaceDoc: (next: LabelDocument) => void
  onElementChange: (id: string, patch: Partial<LabelElement>) => void
  onSampleDataChange: (key: string, value: string) => void
  onSampleDataRemove?: (key: string) => void
  onDeleteSelected: () => void
  onOpenBarcodePicker: () => void
}

export function Inspector({
  doc,
  selected,
  editFocusKey = 0,
  onDocChange,
  onReplaceDoc,
  onElementChange,
  onSampleDataChange,
  onSampleDataRemove,
  onDeleteSelected,
  onOpenBarcodePicker,
}: Props) {
  const stockId = doc.stockId ?? matchStockId(doc.size.w, doc.size.h)
  const groups = stocksGrouped()
  const [newSampleKey, setNewSampleKey] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const editRef = useRef<HTMLElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const barcodeValueRef = useRef<HTMLInputElement>(null)
  const preflight = useMemo(() => runPreflight(doc, doc.sampleData), [doc])
  const selectedIssues = selected
    ? issuesForElement(preflight, selected.id)
    : []

  useEffect(() => {
    if (!selected || editFocusKey < 1) return
    const kind = selected.type
    editRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    const focus = () => {
      if (kind === 'text') {
        textRef.current?.focus({ preventScroll: true })
      } else if (kind === 'barcode') {
        barcodeValueRef.current?.focus({ preventScroll: true })
      }
    }
    // After paint so refs exist; keyed only by editFocusKey so typing
    // does not re-focus and steal the caret.
    const t = window.setTimeout(focus, 0)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on explicit edit intent
  }, [editFocusKey])

  function setCustomSize(w: number, h: number) {
    const nextW = Math.max(1, w)
    const nextH = Math.max(1, h)
    onReplaceDoc(reflowDocumentSize(doc, { w: nextW, h: nextH }))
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
      <section className="edit-selected" ref={editRef}>
        <h2>Edit selected</h2>
        {!selected && (
          <p className="hint">
            Click a barcode or object on the label (or in the list) to edit it
            here.
          </p>
        )}

        {selected && (
          <p className="edit-kind">
            Editing <strong>{typeTitle(selected)}</strong>
          </p>
        )}

        {selected && (
          <div className="edit-block">
            <h3 className="subhead">Intelligent rule</h3>
            <p className="hint">
              Show this object only when sample/batch data matches (print &amp;
              export honor the rule).
            </p>
            <label className="field-stack">
              Field
              <select
                className="input"
                value={selected.visibleWhen?.field ?? ''}
                onChange={(e) => {
                  const field = e.target.value
                  if (!field) {
                    patchSelected({ visibleWhen: undefined })
                    return
                  }
                  patchSelected({
                    visibleWhen: {
                      field,
                      op: selected.visibleWhen?.op ?? 'eq',
                      value: selected.visibleWhen?.value ?? '',
                    },
                  })
                }}
              >
                <option value="">Always visible</option>
                {Object.keys(doc.sampleData).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            {selected.visibleWhen?.field && (
              <>
                <label className="field-stack">
                  Condition
                  <select
                    className="input"
                    value={selected.visibleWhen.op}
                    onChange={(e) =>
                      patchSelected({
                        visibleWhen: {
                          ...selected.visibleWhen!,
                          op: e.target.value as NonNullable<
                            typeof selected.visibleWhen
                          >['op'],
                        },
                      })
                    }
                  >
                    <option value="eq">equals</option>
                    <option value="neq">not equals</option>
                    <option value="contains">contains</option>
                    <option value="empty">is empty</option>
                    <option value="notEmpty">is not empty</option>
                  </select>
                </label>
                {selected.visibleWhen.op !== 'empty' &&
                  selected.visibleWhen.op !== 'notEmpty' && (
                    <label className="field-stack">
                      Value
                      <input
                        className="input"
                        value={selected.visibleWhen.value ?? ''}
                        onChange={(e) =>
                          patchSelected({
                            visibleWhen: {
                              ...selected.visibleWhen!,
                              value: e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                  )}
              </>
            )}
          </div>
        )}

        {selected?.type === 'barcode' && (
          <div className="edit-block">
            <label className="field-stack">
              Barcode data
              <input
                ref={barcodeValueRef}
                className="input"
                value={(selected as BarcodeElement).value}
                placeholder="{{sku}} or (01)…"
                onChange={(e) =>
                  onElementChange(selected.id, { value: e.target.value })
                }
              />
            </label>
            <p className="hint">
              Edits update the canvas live. Use {'{{fields}}'} for batch data.
              Double-click the barcode to change symbology.
            </p>
            <p className="hint">
              Type:{' '}
              <strong>
                {labelForSymbology((selected as BarcodeElement).symbology)}
              </strong>
            </p>
            <div className="stack-btns">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onOpenBarcodePicker}
              >
                Change barcode type…
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setScanOpen(true)}
              >
                Scan / OCR…
              </button>
            </div>
            <ScanDialog
              open={scanOpen}
              target="Barcode data"
              allowPlace={false}
              onClose={() => setScanOpen(false)}
              onUse={(scanValue, symbology?: BarcodeSymbology) => {
                onElementChange(selected.id, {
                  value: scanValue,
                  ...(symbology ? { symbology } : {}),
                })
              }}
            />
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
              Show human-readable text
            </label>
            {selectedIssues.length > 0 && (
              <ul className="preflight-list">
                {selectedIssues.map((issue, i) => (
                  <li
                    key={`${issue.elementId}-${i}`}
                    className={
                      issue.severity === 'error'
                        ? 'preflight-error'
                        : 'preflight-warn'
                    }
                  >
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {selected?.type === 'text' && (
          <div className="edit-block">
            <label className="field-stack">
              Text
              <textarea
                ref={textRef}
                className="textarea"
                rows={4}
                value={(selected as TextElement).value}
                onChange={(e) =>
                  onElementChange(selected.id, { value: e.target.value })
                }
              />
            </label>
            <div className="field-stack">
              <span>Font</span>
              <FontPicker
                value={resolveFontFamily((selected as TextElement).fontFamily)}
                onChange={(fontFamily) =>
                  onElementChange(selected.id, { fontFamily })
                }
              />
            </div>
            <label className="field-stack">
              Size (mm)
              <input
                className="input"
                type="number"
                step="0.1"
                value={round1((selected as TextElement).fontSize)}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    fontSize: Math.max(
                      0.8,
                      round1(Number(e.target.value) || 1),
                    ),
                  })
                }
              />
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
                checked={Boolean((selected as TextElement).autoFit)}
                onChange={(e) =>
                  onElementChange(selected.id, { autoFit: e.target.checked })
                }
              />
              Auto-fit text to box
            </label>
          </div>
        )}

        {selected?.type === 'table' && (
          <div className="edit-block">
            <label className="field-stack">
              Column headers (comma)
              <input
                className="input"
                value={selected.columns}
                onChange={(e) =>
                  onElementChange(selected.id, { columns: e.target.value })
                }
              />
            </label>
            <label className="field-stack">
              Column values (comma, use {'{{fields}}'})
              <input
                className="input"
                value={selected.columnFields}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    columnFields: e.target.value,
                  })
                }
              />
            </label>
            <label className="field-stack">
              Data rows
              <input
                className="input"
                type="number"
                min={1}
                max={40}
                value={selected.rows}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    rows: Math.max(1, Number(e.target.value) || 1),
                  })
                }
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={selected.showHeader !== false}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    showHeader: e.target.checked,
                  })
                }
              />
              Show header
            </label>
          </div>
        )}

        {selected?.type === 'rfid' && (
          <div className="edit-block">
            <label className="field-stack">
              RFID data
              <input
                className="input"
                value={selected.value}
                onChange={(e) =>
                  onElementChange(selected.id, { value: e.target.value })
                }
              />
            </label>
            <label className="field-stack">
              Bank
              <select
                className="input"
                value={selected.bank ?? 'E'}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    bank: e.target.value as 'E' | 'U' | 'T' | 'K',
                  })
                }
              >
                <option value="E">EPC</option>
                <option value="U">User</option>
                <option value="T">TID</option>
                <option value="K">Kill</option>
              </select>
            </label>
            <p className="hint">Needs an RFID-capable Zebra (ZPL ^RF).</p>
          </div>
        )}

        {selected?.type === 'datetime' && (
          <div className="edit-block">
            <label className="field-stack">
              Format
              <select
                className="select"
                value={
                  DATETIME_FORMAT_PRESETS.some(
                    (p) => p.value === (selected as DateTimeElement).format,
                  )
                    ? (selected as DateTimeElement).format
                    : '__custom'
                }
                onChange={(e) => {
                  if (e.target.value === '__custom') return
                  onElementChange(selected.id, { format: e.target.value })
                }}
              >
                {DATETIME_FORMAT_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
                <option value="__custom">Custom…</option>
              </select>
            </label>
            <label className="field-stack">
              Custom format
              <input
                className="input"
                value={(selected as DateTimeElement).format}
                onChange={(e) =>
                  onElementChange(selected.id, { format: e.target.value })
                }
              />
            </label>
            <label className="field-stack">
              Source field (optional)
              <input
                className="input"
                value={(selected as DateTimeElement).sourceField || ''}
                placeholder="Empty = print time"
                onChange={(e) =>
                  onElementChange(selected.id, {
                    sourceField: e.target.value.trim() || undefined,
                  })
                }
              />
            </label>
            <div className="field-stack">
              <span>Font</span>
              <FontPicker
                value={resolveFontFamily(
                  (selected as DateTimeElement).fontFamily,
                )}
                onChange={(fontFamily) =>
                  onElementChange(selected.id, { fontFamily })
                }
              />
            </div>
            <label className="field-stack">
              Size (mm)
              <input
                className="input"
                type="number"
                step="0.1"
                value={round1((selected as DateTimeElement).fontSize)}
                onChange={(e) =>
                  onElementChange(selected.id, {
                    fontSize: Math.max(
                      0.8,
                      round1(Number(e.target.value) || 1),
                    ),
                  })
                }
              />
            </label>
          </div>
        )}

        {selected?.type === 'image' && (
          <div className="edit-block">
            <p className="hint">
              {(selected as ImageElement).name || 'Image'} — PNG/JPG
            </p>
            <label className="btn btn-secondary file-btn wide">
              Replace image…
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
          </div>
        )}

        {selected?.type === 'rect' && (
          <div className="edit-block">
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
          </div>
        )}

        {selected?.type === 'line' && (
          <div className="edit-block">
            <label className="field-stack">
              Length (mm)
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
          </div>
        )}

        {selected && (
          <details className="geo-details">
            <summary>Position &amp; size</summary>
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
                  onChange={(e) => {
                    const side = Math.max(0.5, Number(e.target.value) || 0.5)
                    if (
                      selected.type === 'barcode' &&
                      isSquareBarcodeSymbology(selected.symbology)
                    ) {
                      patchSelected({ w: side, h: side })
                      return
                    }
                    patchSelected({ w: side })
                  }}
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
                  onChange={(e) => {
                    const side = Math.max(0.5, Number(e.target.value) || 0.5)
                    if (
                      selected.type === 'barcode' &&
                      isSquareBarcodeSymbology(selected.symbology)
                    ) {
                      patchSelected({ w: side, h: side })
                      return
                    }
                    patchSelected({ h: side })
                  }}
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
          </details>
        )}

        {selected && (
          <button
            type="button"
            className="btn btn-destructive"
            onClick={onDeleteSelected}
          >
            Delete
          </button>
        )}
      </section>

      <section>
        <h2>Label size</h2>
        <label className="field-stack">
          Stock preset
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
            W (mm)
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
            H (mm)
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
            W (in)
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
            H (in)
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
            Swap W ↔ H
          </button>
        </div>
        <label className="field-stack">
          Name
          <input
            className="input"
            value={doc.name}
            onChange={(e) => onDocChange({ name: e.target.value })}
          />
        </label>
        <label className="field-stack">
          DPI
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
        <p className="hint">Preview values for {'{{fields}}'}.</p>
        {Object.entries(doc.sampleData).map(([key, value]) => (
          <div className="sample-field-row" key={key}>
            <label className="field-stack sample-field-main">
              {key}
              <input
                className="input"
                value={value}
                onChange={(e) => onSampleDataChange(key, e.target.value)}
              />
            </label>
            {onSampleDataRemove && (
              <button
                type="button"
                className="btn btn-outline btn-sm sample-field-remove"
                title={`Remove ${key}`}
                aria-label={`Remove sample field ${key}`}
                onClick={() => onSampleDataRemove(key)}
              >
                ×
              </button>
            )}
          </div>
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
        <h2>Pre-flight</h2>
        {preflight.length === 0 ? (
          <p className="hint preflight-ok">No barcode / DPI issues.</p>
        ) : (
          <ul className="preflight-list">
            {preflight.map((issue, i) => (
              <li
                key={`${issue.elementId}-${i}`}
                className={
                  issue.severity === 'error' ? 'preflight-error' : 'preflight-warn'
                }
              >
                {issue.message}
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  )
}

function typeTitle(el: LabelElement): string {
  if (el.type === 'barcode') return labelForSymbology(el.symbology)
  if (el.type === 'rect') return 'Box'
  if (el.type === 'datetime') return 'Date / time'
  return el.type.charAt(0).toUpperCase() + el.type.slice(1)
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

/**
 * Only empty falls back. An imported family that is not in the catalog is a
 * real choice the user made upstream, and the picker can show it as-is.
 */
function resolveFontFamily(family: string | undefined): string {
  return family?.trim() || DEFAULT_LABEL_FONT_FAMILY
}
