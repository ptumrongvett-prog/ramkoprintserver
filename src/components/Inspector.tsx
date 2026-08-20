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
import type { ElementPatch, SharedValue } from '../lib/multiEdit'
import {
  buildSelectionPatches,
  describeSelection,
  selectionForProp,
  sharedValue,
} from '../lib/multiEdit'
import { applyStockSize, reflowDocumentSize, rotateLabelOrientation } from '../lib/applyStock'
import {
  DEFAULT_LABEL_FONT_FAMILY,
  labelForSymbology,
} from '../lib/barcodeCatalog'
import {
  isRetailBarcodeSymbology,
  isSquareBarcodeSymbology,
  normalizeRetailBarcodeText,
} from '../lib/barcode'
import { DATETIME_FORMAT_PRESETS } from '../lib/datetime'
import { issuesForElement, runPreflight } from '../lib/preflight'
import {
  formatStockOption,
  inchToMm,
  matchStockId,
  mmToInch,
  stocksGrouped,
} from '../lib/zebraStocks'
import {
  buildRowData,
  DEFAULT_SERIAL_PAD,
  defaultSerialConfig,
  formatSerialValue,
} from '../lib/serial'
import {
  nextTextRefName,
  normalizeRefName,
  RAMKO_QR_FIVE_FIELD,
  resolveBarcodePayload,
  suggestComposeFormula,
  suggestRamkoComposeFormula,
} from '../lib/resolve'
import { PartsQuickPickMenu } from './PartsQuickPickMenu'
import type { MasterPart } from '../lib/partsMaster'
import {
  promptKeyForElement,
  promptKeySlug,
  withSyncedPrintForm,
} from '../lib/printForms'

type Props = {
  doc: LabelDocument
  selected: LabelElement | null
  /** Every selected element; edits broadcast to all of them. */
  selection?: LabelElement[]
  /** Bumped when the value field should receive focus (click-to-edit). */
  editFocusKey?: number
  /** Show label size / sample data / preflight (from context menu or idle). */
  showDocSettings?: boolean
  onCloseDocSettings?: () => void
  onDocChange: (patch: Partial<LabelDocument>) => void
  onReplaceDoc: (next: LabelDocument) => void
  onElementChange: (id: string, patch: Partial<LabelElement>) => void
  /** Batched multi-element write — one undo step for the whole selection. */
  onElementsChange?: (patches: ElementPatch[]) => void
  onSampleDataChange: (key: string, value: string) => void
  onSampleDataRemove?: (key: string) => void
  /** Part# pick → update barcode + DESC together. */
  onApplyPart?: (part: MasterPart) => void
  onDeleteSelected: () => void
  onOpenBarcodePicker: () => void
  /** Enter free crop mode for the selected photo (drag a box on the canvas). */
  onCropImage?: (elementId: string) => void
}

export function Inspector({
  doc,
  selected,
  selection,
  editFocusKey = 0,
  showDocSettings = false,
  onCloseDocSettings,
  onDocChange,
  onReplaceDoc,
  onElementChange,
  onElementsChange,
  onSampleDataChange,
  onSampleDataRemove,
  onApplyPart,
  onDeleteSelected,
  onOpenBarcodePicker,
  onCropImage,
}: Props) {
  const stockId = doc.stockId ?? matchStockId(doc.size.w, doc.size.h)
  const groups = stocksGrouped()
  const [newSampleKey, setNewSampleKey] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [partPickMenu, setPartPickMenu] = useState<{
    x: number
    y: number
  } | null>(null)
  const editRef = useRef<HTMLElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const barcodeValueRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null)
  const preflight = useMemo(() => runPreflight(doc, doc.sampleData), [doc])
  const selectedIssues = selected
    ? issuesForElement(preflight, selected.id)
    : []

  /** Everything the panel writes to. Falls back to the primary alone. */
  const targets = useMemo<LabelElement[]>(() => {
    if (selection && selection.length) return selection
    return selected ? [selected] : []
  }, [selection, selected])
  const multi = targets.length > 1

  /** Common value across the selection, or `mixed` when they disagree. */
  function shared<T>(prop: string, normalize?: (raw: unknown) => T) {
    return sharedValue<T>(targets, prop, selected, normalize)
  }
  /** How many selected objects a control will actually write to. */
  function countFor(prop: string): number {
    return selectionForProp(targets, prop, selected).length
  }
  function appliesHint(prop: string): string | null {
    const n = countFor(prop)
    return multi && n > 1 ? `Applies to all ${n} selected` : null
  }
  function geoMixed(prop: string): boolean {
    return multi && shared<number>(prop, asNum).mixed
  }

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

  /**
   * Write to the whole selection, not just the primary. Every selected object
   * that supports a property gets it; the rest are skipped, so text + barcode
   * together is safe.
   */
  function patchSelected(patch: Partial<LabelElement>) {
    if (!selected) return
    if (targets.length < 2) {
      onElementChange(selected.id, patch)
      return
    }
    const patches = buildSelectionPatches(targets, patch, selected)
    if (!patches.length) return
    if (patches.length === 1 || !onElementsChange) {
      for (const p of patches) onElementChange(p.id, p.patch)
      return
    }
    onElementsChange(patches)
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

  /** True when the selected text/barcode uses {{serial}} (or the serial field). */
  function usesSerialToken(value: string): boolean {
    const field = (doc.serial?.field || 'serial').trim() || 'serial'
    const re = new RegExp(
      `\\{\\{\\s*(?:serial|${field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})\\s*\\}\\}`,
      'i',
    )
    return re.test(value)
  }

  function setSerialDigits(padRaw: number) {
    const pad = Math.min(12, Math.max(1, Math.floor(padRaw) || DEFAULT_SERIAL_PAD))
    const serial = doc.serial
      ? { ...doc.serial, pad, kind: 'numeric' as const }
      : defaultSerialConfig({ pad })
    const preview = formatSerialValue(serial, serial.start)
    onDocChange({
      serial,
      sampleData: { ...doc.sampleData, [serial.field]: preview },
    })
    onSampleDataChange(serial.field, preview)
  }

  const serialDigitsControl = (value: string) => {
    if (!usesSerialToken(value)) return null
    const pad = doc.serial?.pad ?? DEFAULT_SERIAL_PAD
    const sample = '0'.repeat(Math.max(0, pad - 1)) + '1'
    return (
      <label className="field-stack">
        Running digits
        <input
          className="input"
          type="number"
          min={1}
          max={12}
          value={pad}
          title={`How many digits · e.g. ${sample}`}
          onChange={(e) => setSerialDigits(Number(e.target.value))}
        />
        <span className="hint">
          Never repeats · shows like <strong>{sample}</strong>
        </span>
      </label>
    )
  }

  /** Pick Part # → Part text + DESC + Customer (and barcode) always follow. */
  function handlePartPicked(part: MasterPart) {
    if (onApplyPart) {
      onApplyPart(part)
      return
    }
    onSampleDataChange('sku', part.part)
    onSampleDataChange('part', part.part)
    if (part.description) {
      onSampleDataChange('product_name', part.description)
      onSampleDataChange('description', part.description)
    }
    if (part.customer) {
      onSampleDataChange('customer', part.customer)
      onSampleDataChange('CUSTOMER', part.customer)
    }
    if (selected?.type === 'barcode') {
      const bc = selected as BarcodeElement
      const isCompose =
        bc.symbology === 'qrcode' ||
        bc.symbology === 'datamatrix' ||
        bc.symbology === 'gs1qrcode'
      if (isCompose) {
        if (!bc.value.trim() || bc.value.includes('{{sku}}')) {
          patchSelected({
            value: bc.value.trim() ? bc.value : '{{sku}}',
          })
        }
      } else {
        patchSelected({ value: part.part })
      }
    }
  }

  return (
    <aside className={`panel inspector${selected ? '' : ' is-idle'}`}>
      {selected && (
      <section className="edit-selected" ref={editRef}>
        <h2>Edit selected</h2>

        {selected && (
          <p className="edit-kind">
            Editing{' '}
            <strong>
              {multi ? `${targets.length} selected` : typeTitle(selected)}
            </strong>
            {multi && ` · ${describeSelection(targets)}`}
            {selected.refName ? ` · [${normalizeRefName(selected.refName)}]` : ''}
          </p>
        )}

        {selected &&
          (selected.type === 'text' ||
            selected.type === 'datetime' ||
            selected.type === 'barcode') && (
            <label className="field-stack">
              Object name
              <div className="row2">
                <input
                  className="input"
                  value={selected.refName ?? ''}
                  placeholder="e.g. lot or TEXT1"
                  onChange={(e) => {
                    const name = e.target.value.trim() || undefined
                    if (!selected.promptReq) {
                      patchSelected({ refName: name })
                      return
                    }
                    // Keep {{key}} + print form in sync when renaming a Req field.
                    const key = name ? promptKeySlug(name) : ''
                    const nextEls = doc.elements.map((el) => {
                      if (el.id !== selected.id) return el
                      if (
                        (el.type === 'text' || el.type === 'barcode') &&
                        key
                      ) {
                        return {
                          ...el,
                          refName: name,
                          promptReq: true,
                          value: `{{${key}}}`,
                        }
                      }
                      if (el.type === 'datetime' && key) {
                        return {
                          ...el,
                          refName: name,
                          promptReq: true,
                          sourceField: key,
                        }
                      }
                      return { ...el, refName: name, promptReq: true }
                    })
                    onReplaceDoc(
                      withSyncedPrintForm({ ...doc, elements: nextEls }),
                    )
                  }}
                />
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  title="Assign next free TEXT#"
                  onClick={() =>
                    patchSelected({ refName: nextTextRefName(doc) })
                  }
                >
                  Auto
                </button>
              </div>
              <span className="hint">
                Use in QR as{' '}
                <code>
                  [
                  {normalizeRefName(selected.refName || 'TEXT1')}
                  ]
                </code>
                . For print prompts, name the field (e.g. <code>lot</code>) and
                tick Req.
              </span>
              <label className="check" style={{ marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={Boolean(selected.promptReq)}
                  onChange={(e) => {
                    const on = e.target.checked
                    const key =
                      promptKeyForElement(selected) ||
                      promptKeySlug(selected.refName || '')
                    if (on && !key) {
                      // Need a name before Req can bind a {{field}}.
                      return
                    }
                    const nextEls = doc.elements.map((el) => {
                      if (el.id !== selected.id) return el
                      if (!on) {
                        return { ...el, promptReq: undefined }
                      }
                      if (el.type === 'text' || el.type === 'barcode') {
                        const hasToken = /\{\{\s*[\w.]+\s*\}\}/.test(
                          el.value || '',
                        )
                        return {
                          ...el,
                          promptReq: true,
                          refName: el.refName || key,
                          value: hasToken ? el.value : `{{${key}}}`,
                        }
                      }
                      if (el.type === 'datetime') {
                        return {
                          ...el,
                          promptReq: true,
                          refName: el.refName || key,
                          sourceField: el.sourceField || key,
                        }
                      }
                      return {
                        ...el,
                        promptReq: true,
                        refName: el.refName || key,
                      }
                    })
                    onReplaceDoc(
                      withSyncedPrintForm({ ...doc, elements: nextEls }),
                    )
                  }}
                />
                Req — ask before print
              </label>
              {selected.promptReq && (
                <span className="hint">
                  Viewer fills{' '}
                  <code>{`{{${promptKeyForElement(selected) || '…'}}}`}</code>{' '}
                  then prints. Save the template when done.
                </span>
              )}
              {!selected.promptReq && !selected.refName?.trim() && (
                <span className="hint">
                  Type an Object name first (e.g. <code>lot</code>), then tick
                  Req.
                </span>
              )}
            </label>
          )}

        {multi && (
          <p className="hint edit-multi-hint">
            Changes below apply to <strong>all selected</strong> objects that
            support them. Fields that differ show blank / “Mixed”.
          </p>
        )}

        {selected && (
          <div className="edit-block">
            <h3 className="subhead">Print</h3>
            <label className="check-row">
              <input
                type="checkbox"
                checked={Boolean(selected.hideOnPrint)}
                onChange={(e) =>
                  patchSelected({
                    hideOnPrint: e.target.checked ? true : undefined,
                  })
                }
              />
              Hide when printing
            </label>
            <p className="hint">
              Stays on the canvas (dimmed) — not drawn on the print. Named
              fields (e.g. JT, RUNNO) still feed barcode / QR formulas like{' '}
              <code>[JT][RUNNO]</code>.
            </p>
          </div>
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
            {(() => {
              const isComposeCode =
                (selected as BarcodeElement).symbology === 'qrcode' ||
                (selected as BarcodeElement).symbology === 'datamatrix' ||
                (selected as BarcodeElement).symbology === 'gs1qrcode'
              const barcodeValue = shared<string>('value').mixed
                ? ''
                : (selected as BarcodeElement).value
              return (
                <>
            <label className="field-stack">
              {isComposeCode ? 'QR formula (type freely)' : 'Barcode data'}
              {isComposeCode ? (
                <textarea
                  ref={barcodeValueRef}
                  className="textarea"
                  rows={3}
                  spellCheck={false}
                  value={barcodeValue}
                  placeholder="[PT_NUMBER]:[CODE1][JULIANDATE][RUNNINGNO]-[LOTNUMBER]"
                  title="Right-click to Load sheet and pick a Part #"
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setPartPickMenu({ x: e.clientX, y: e.clientY })
                  }}
                  onChange={(e) =>
                    patchSelected({ value: e.target.value })
                  }
                />
              ) : (
                <input
                  ref={barcodeValueRef}
                  className="input"
                  value={barcodeValue}
                  placeholder={
                    shared<string>('value').mixed
                      ? 'Mixed — type to set all selected'
                      : '{{sku}} or (01)…'
                  }
                  title="Right-click to Load sheet and pick a Part #"
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setPartPickMenu({ x: e.clientX, y: e.clientY })
                  }}
                  onChange={(e) =>
                    patchSelected({ value: e.target.value })
                  }
                  onBlur={(e) => {
                    const sym = (selected as BarcodeElement).symbology
                    if (!isRetailBarcodeSymbology(sym)) return
                    const fixed = normalizeRetailBarcodeText(sym, e.target.value)
                    if (fixed !== e.target.value) {
                      patchSelected({ value: fixed })
                    }
                  }}
                />
              )}
            </label>
            <p className="hint">
              Right-click → Load sheet → choose Part # (updates Part # + DESC)
            </p>
            {isComposeCode && (
              <p className="hint">
                Values in the QR have no spaces. Object tokens look like{' '}
                <code>[PT_NUMBER]</code> — ISO headers such as <code>[)&gt;</code>{' '}
                stay as typed.
                <br />
                Example scan string:{' '}
                <code>(P)2100751-00-A:(1T)RMK262150000001-30000252</code>
                <br />
                Formula:{' '}
                <code>
                  [PT_NUMBER]:[CODE1][JULIANDATE][RUNNINGNO]-[LOTNUMBER]
                </code>
              </p>
            )}
            {serialDigitsControl(barcodeValue)}
            {appliesHint('value') && (
              <p className="hint">{appliesHint('value')} barcodes.</p>
            )}
            {!isComposeCode && (
              <p className="hint">
                Edits update the canvas live. Use {'{{fields}}'} for batch data.
                Double-click the barcode to change symbology.
                {isRetailBarcodeSymbology(
                  (selected as BarcodeElement).symbology,
                )
                  ? ' UPC/EAN last digit is the check digit — invalid values are auto-corrected.'
                  : ''}
              </p>
            )}
            {isComposeCode ? (
              <div className="edit-block qr-payload-help">
                <p className="hint">Insert object</p>
                <div className="data-field-chips">
                  {doc.elements
                    .filter(
                      (el) =>
                        el.refName &&
                        (el.type === 'text' || el.type === 'datetime') &&
                        el.id !== selected.id,
                    )
                    .map((el) => {
                      const name = normalizeRefName(el.refName!)
                      return (
                        <button
                          key={el.id}
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() =>
                            patchSelected({
                              value: `${(selected as BarcodeElement).value}[${name}]`,
                            })
                          }
                        >
                          [{name}]
                        </button>
                      )
                    })}
                </div>
                <div className="stack-btns">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const ramko = suggestRamkoComposeFormula(doc, selected.id)
                      const formula =
                        ramko || suggestComposeFormula(doc, selected.id)
                      if (!formula) return
                      patchSelected({ value: formula })
                    }}
                    disabled={
                      !suggestRamkoComposeFormula(doc, selected.id) &&
                      !suggestComposeFormula(doc, selected.id)
                    }
                  >
                    {suggestRamkoComposeFormula(doc, selected.id)
                      ? 'Ramko QR pattern'
                      : 'Insert all objects'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      patchSelected({ value: RAMKO_QR_FIVE_FIELD })
                      if (!doc.serial) {
                        const serial = defaultSerialConfig()
                        onDocChange({
                          serial,
                          sampleData: {
                            ...doc.sampleData,
                            [serial.field]: formatSerialValue(
                              serial,
                              serial.start,
                            ),
                            lot: doc.sampleData.lot || '30000252',
                          },
                        })
                      }
                    }}
                  >
                    Legacy {'{{fields}}'}
                  </button>
                </div>
                <p className="hint">
                  Encodes:{' '}
                  <code>
                    {resolveBarcodePayload(
                      (selected as BarcodeElement).value,
                      buildRowData(doc, undefined, 0),
                      doc,
                      (selected as BarcodeElement).symbology,
                    ) || '—'}
                  </code>
                </p>
              </div>
            ) : null}
                </>
              )
            })()}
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
                patchSelected({
                  value: scanValue,
                  ...(symbology ? { symbology } : {}),
                })
              }}
            />
            <label className="check">
              <TriCheckbox
                state={shared<boolean>('humanReadable', asBool)}
                onChange={(next) => patchSelected({ humanReadable: next })}
              />
              Show human-readable text
            </label>
            {Boolean((selected as BarcodeElement).humanReadable) && (
              <div className="field-stack">
                <span>
                  Barcode text font
                  {shared<string>('fontFamily', asFont).mixed && (
                    <span className="mixed-tag"> · Mixed</span>
                  )}
                </span>
                <FontPicker
                  value={resolveFontFamily(
                    (selected as BarcodeElement).fontFamily,
                  )}
                  onChange={(fontFamily) => patchSelected({ fontFamily })}
                />
              </div>
            )}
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
                data-testid="text-value"
                rows={4}
                value={
                  shared<string>('value').mixed
                    ? ''
                    : (selected as TextElement).value
                }
                placeholder={
                  shared<string>('value').mixed
                    ? 'Mixed — type to set all selected'
                    : undefined
                }
                title="Right-click to Load sheet and pick a Part #"
                onContextMenu={(e) => {
                  e.preventDefault()
                  setPartPickMenu({ x: e.clientX, y: e.clientY })
                }}
                onChange={(e) =>
                  patchSelected({ value: e.target.value })
                }
              />
            </label>
            <p className="hint">
              Right-click → Load sheet → choose Part # (updates Part # + DESC)
            </p>
            {serialDigitsControl(
              shared<string>('value').mixed
                ? ''
                : (selected as TextElement).value,
            )}
            {appliesHint('value') && (
              <p className="hint">{appliesHint('value')} text objects.</p>
            )}
            <div className="field-stack">
              <span>
                Font
                {shared<string>('fontFamily', asFont).mixed && (
                  <span className="mixed-tag"> · Mixed</span>
                )}
              </span>
              <FontPicker
                value={resolveFontFamily((selected as TextElement).fontFamily)}
                onChange={(fontFamily) =>
                  patchSelected({ fontFamily })
                }
              />
            </div>
            <label className="field-stack">
              Size (mm)
              <input
                className="input"
                type="number"
                step="0.1"
                placeholder={
                  shared<number>('fontSize', asNum).mixed ? 'Mixed' : undefined
                }
                value={
                  shared<number>('fontSize', asNum).mixed
                    ? ''
                    : round1((selected as TextElement).fontSize)
                }
                onChange={(e) =>
                  patchSelected({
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
                <TriCheckbox
                  testId="text-bold"
                  state={shared<boolean>('bold', asBool)}
                  onChange={(next) => patchSelected({ bold: next })}
                />
                Bold
              </label>
              <label className="check">
                <TriCheckbox
                  testId="text-italic"
                  state={shared<boolean>('italic', asBool)}
                  onChange={(next) => patchSelected({ italic: next })}
                />
                Italic
              </label>
            </div>
            <TextAlignControl
              value={
                (shared<string>('align').mixed
                  ? 'left'
                  : (selected as TextElement).align) || 'left'
              }
              mixed={shared<string>('align').mixed}
              onChange={(align) => patchSelected({ align })}
            />
            <p className="hint">
              Long text wraps automatically at the box width or the label
              edge — whichever is narrower. Resize the box to break lines
              earlier.
            </p>
            <label className="check">
              <TriCheckbox
                testId="text-wrap"
                state={shared<boolean>('wrap', (v) =>
                  v === undefined ? true : Boolean(v),
                )}
                onChange={(next) => patchSelected({ wrap: next })}
              />
              Wrap text inside box
            </label>
            <label className="check">
              <TriCheckbox
                state={shared<boolean>('autoFit', asBool)}
                onChange={(next) => patchSelected({ autoFit: next })}
              />
              Auto-fit text to box
              <span className="hint">
                (disabled shop-wide — font size stays as designed)
              </span>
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
                  patchSelected({ columns: e.target.value })
                }
              />
            </label>
            <label className="field-stack">
              Column values (comma, use {'{{fields}}'})
              <input
                className="input"
                value={selected.columnFields}
                onChange={(e) =>
                  patchSelected({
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
                  patchSelected({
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
                  patchSelected({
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
                  patchSelected({ value: e.target.value })
                }
              />
            </label>
            <label className="field-stack">
              Bank
              <select
                className="input"
                value={selected.bank ?? 'E'}
                onChange={(e) =>
                  patchSelected({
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
                  patchSelected({ format: e.target.value })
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
            {(selected as DateTimeElement).format === 'YYDDD' ||
            (selected as DateTimeElement).format === 'JULIAN' ? (
              <p className="hint">
                Auto at print · 5 digits (e.g. 1 Jan 2026 → 26001). Day changes
                at 6:00 AM, not midnight. Leave source field empty.
              </p>
            ) : null}
            <label className="field-stack">
              Custom format
              <input
                className="input"
                value={(selected as DateTimeElement).format}
                onChange={(e) =>
                  patchSelected({ format: e.target.value })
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
                  patchSelected({
                    sourceField: e.target.value.trim() || undefined,
                  })
                }
              />
            </label>
            <div className="field-stack">
              <span>
                Font
                {shared<string>('fontFamily', asFont).mixed && (
                  <span className="mixed-tag"> · Mixed</span>
                )}
              </span>
              <FontPicker
                value={resolveFontFamily(
                  (selected as DateTimeElement).fontFamily,
                )}
                onChange={(fontFamily) =>
                  patchSelected({ fontFamily })
                }
              />
            </div>
            <label className="field-stack">
              Size (mm)
              <input
                className="input"
                type="number"
                step="0.1"
                placeholder={
                  shared<number>('fontSize', asNum).mixed ? 'Mixed' : undefined
                }
                value={
                  shared<number>('fontSize', asNum).mixed
                    ? ''
                    : round1((selected as DateTimeElement).fontSize)
                }
                onChange={(e) =>
                  patchSelected({
                    fontSize: Math.max(
                      0.8,
                      round1(Number(e.target.value) || 1),
                    ),
                  })
                }
              />
            </label>
            <TextAlignControl
              value={
                (shared<string>('align').mixed
                  ? 'left'
                  : (selected as DateTimeElement).align) || 'left'
              }
              mixed={shared<string>('align').mixed}
              onChange={(align) => patchSelected({ align })}
            />
          </div>
        )}

        {selected?.type === 'image' && (
          <div className="edit-block">
            <p className="hint">
              {(selected as ImageElement).name || 'Image'} — PNG/JPG
            </p>
            {onCropImage && (selected as ImageElement).src && (
              <button
                type="button"
                className="btn btn-secondary wide"
                onClick={() => onCropImage(selected.id)}
              >
                Crop image…
              </button>
            )}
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
                    patchSelected({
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
                  patchSelected({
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
                  patchSelected({ stroke: e.target.value })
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
                  patchSelected({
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
                  patchSelected({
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
                  patchSelected({
                    strokeWidth: Math.max(0.05, Number(e.target.value) || 0.4),
                  })
                }
              />
            </label>
          </div>
        )}

        {selected && (
          <details className="geo-details">
            <summary>
              Position &amp; size{multi ? ` · ${targets.length} objects` : ''}
            </summary>
            {multi && (
              <p className="hint">
                Setting a value here moves/resizes every selected object to it.
              </p>
            )}
            <div className="row2">
              <label className="field-stack">
                X (mm)
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  placeholder={geoMixed('x') ? 'Mixed' : undefined}
                  value={geoMixed('x') ? '' : round1(selected.x)}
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
                  placeholder={geoMixed('y') ? 'Mixed' : undefined}
                  value={geoMixed('y') ? '' : round1(selected.y)}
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
                  placeholder={geoMixed('w') ? 'Mixed' : undefined}
                  value={geoMixed('w') ? '' : round1(selected.w)}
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
                  placeholder={geoMixed('h') ? 'Mixed' : undefined}
                  value={geoMixed('h') ? '' : round1(selected.h)}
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
                placeholder={geoMixed('rotation') ? 'Mixed' : undefined}
                value={
                  geoMixed('rotation') ? '' : round1(selected.rotation || 0)
                }
                onChange={(e) =>
                  patchSelected({ rotation: Number(e.target.value) || 0 })
                }
              />
            </label>
          </details>
        )}

        <button
          type="button"
          className="btn btn-destructive"
          onClick={onDeleteSelected}
        >
          Delete
        </button>
      </section>
      )}

      {showDocSettings && (
      <>
      <section>
        <div className="inspector-doc-head">
          <h2>Label size</h2>
          {onCloseDocSettings && !selected && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onCloseDocSettings}
            >
              Close
            </button>
          )}
        </div>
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
            {doc.size.w >= doc.size.h
              ? '↕ Portrait (swap W ↔ H)'
              : '↔ Landscape (swap W ↔ H)'}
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
      </>
      )}
      {partPickMenu && (
        <PartsQuickPickMenu
          x={partPickMenu.x}
          y={partPickMenu.y}
          activePart={
            doc.sampleData.sku || doc.sampleData.part || undefined
          }
          onClose={() => setPartPickMenu(null)}
          onPick={(part: MasterPart) => {
            handlePartPicked(part)
            setPartPickMenu(null)
          }}
        />
      )}
    </aside>
  )
}

function TextAlignControl({
  value,
  mixed,
  onChange,
}: {
  value: 'left' | 'center' | 'right'
  mixed?: boolean
  onChange: (next: 'left' | 'center' | 'right') => void
}) {
  const current = value === 'center' || value === 'right' ? value : 'left'
  return (
    <div className="field-stack">
      <span>
        Align
        {mixed ? <span className="mixed-tag"> · Mixed</span> : null}
      </span>
      <div className="text-align-group" role="group" aria-label="Text align">
        {(
          [
            ['left', 'Left'],
            ['center', 'Center'],
            ['right', 'Right'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`btn btn-sm btn-outline${
              !mixed && current === id ? ' is-active' : ''
            }`}
            aria-pressed={!mixed && current === id}
            onClick={() => onChange(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <span className="hint">
        Positions lines inside the text box (left / center / right).
      </span>
    </div>
  )
}

/**
 * Checkbox that shows indeterminate when the selection disagrees; clicking a
 * mixed box turns the property on for everything selected.
 */
function TriCheckbox({
  state,
  onChange,
  testId,
}: {
  state: SharedValue<boolean>
  onChange: (next: boolean) => void
  testId?: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state.mixed
  }, [state.mixed])
  return (
    <input
      ref={ref}
      type="checkbox"
      data-testid={testId}
      data-mixed={state.mixed ? 'true' : undefined}
      checked={state.mixed ? false : Boolean(state.value)}
      onChange={(e) => onChange(state.mixed ? true : e.target.checked)}
    />
  )
}

function asBool(raw: unknown): boolean {
  return Boolean(raw)
}

function asNum(raw: unknown): number {
  return round1(Number(raw) || 0)
}

function asFont(raw: unknown): string {
  return resolveFontFamily(typeof raw === 'string' ? raw : undefined)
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
