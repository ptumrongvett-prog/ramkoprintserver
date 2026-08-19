import type { ElementType, LabelElement } from '../types/label'

/**
 * Broadcasting an inspector edit across a multi-selection.
 *
 * The Edit-selected panel is rendered from one "primary" element (the last
 * one clicked) but writes to every selected object that can accept the
 * property, so ticking Bold with three text boxes selected bolds all three.
 */

const ALL_TYPES: ElementType[] = [
  'text',
  'rect',
  'line',
  'barcode',
  'image',
  'datetime',
  'table',
  'rfid',
]

/** Which element kinds accept each editable property. */
const PROP_TYPES: Record<string, ElementType[]> = {
  x: ALL_TYPES,
  y: ALL_TYPES,
  w: ALL_TYPES,
  h: ALL_TYPES,
  rotation: ALL_TYPES,
  refName: ALL_TYPES,
  visibleWhen: ALL_TYPES,
  hideOnPrint: ALL_TYPES,

  value: ['text', 'barcode', 'rfid'],
  fontFamily: ['text', 'datetime', 'barcode'],
  fontSize: ['text', 'datetime', 'table'],
  bold: ['text', 'datetime'],
  italic: ['text', 'datetime'],
  underline: ['text', 'datetime'],
  color: ['text', 'datetime'],
  align: ['text', 'datetime'],
  wrap: ['text'],
  autoFit: ['text', 'datetime'],
  minFontSize: ['text', 'datetime'],

  fill: ['rect'],
  stroke: ['rect', 'line', 'table'],
  strokeWidth: ['rect', 'line', 'table'],

  symbology: ['barcode'],
  humanReadable: ['barcode'],

  src: ['image'],
  name: ['image'],

  format: ['datetime'],
  sourceField: ['datetime'],

  columns: ['table'],
  columnFields: ['table'],
  rows: ['table'],
  headerFontSize: ['table'],
  showHeader: ['table'],

  bank: ['rfid'],
}

/**
 * Properties several kinds share by name but not by meaning — a text value and
 * an RFID payload are both `value`. These only travel to elements of the same
 * kind as the primary, so editing text with a barcode also selected never
 * overwrites the barcode data.
 */
const KIND_SCOPED_PROPS = new Set(['value', 'format'])

export function supportsProp(type: ElementType, prop: string): boolean {
  const types = PROP_TYPES[prop]
  return types ? types.includes(type) : false
}

export type ElementPatch = { id: string; patch: Partial<LabelElement> }

/**
 * Fan one inspector patch out over the selection. Each element only receives
 * the keys it supports; elements left with nothing are dropped, so a mixed
 * text + barcode selection never gets a nonsense write.
 */
export function buildSelectionPatches(
  elements: LabelElement[],
  patch: Partial<LabelElement>,
  primary?: LabelElement | null,
): ElementPatch[] {
  const entries = Object.entries(patch as Record<string, unknown>)
  if (!entries.length) return []
  const out: ElementPatch[] = []
  for (const el of elements) {
    const scoped: Record<string, unknown> = {}
    for (const [key, value] of entries) {
      if (!supportsProp(el.type, key)) continue
      if (
        KIND_SCOPED_PROPS.has(key) &&
        primary &&
        el.type !== primary.type
      )
        continue
      scoped[key] = value
    }
    if (Object.keys(scoped).length) {
      out.push({ id: el.id, patch: scoped as Partial<LabelElement> })
    }
  }
  return out
}

/** Selected elements that can accept `prop` — the ones a control speaks for. */
export function selectionForProp(
  elements: LabelElement[],
  prop: string,
  primary?: LabelElement | null,
): LabelElement[] {
  return elements.filter((el) => {
    if (!supportsProp(el.type, prop)) return false
    if (KIND_SCOPED_PROPS.has(prop) && primary && el.type !== primary.type)
      return false
    return true
  })
}

export type SharedValue<T> = { mixed: boolean; value: T | undefined }

/**
 * The value a control should display: the common one, or `mixed` when the
 * selection disagrees (render blank / indeterminate in that case).
 */
export function sharedValue<T>(
  elements: LabelElement[],
  prop: string,
  primary?: LabelElement | null,
  normalize: (raw: unknown) => T = (raw) => raw as T,
): SharedValue<T> {
  const targets = selectionForProp(elements, prop, primary)
  if (!targets.length) return { mixed: false, value: undefined }
  const first = normalize((targets[0] as unknown as Record<string, unknown>)[prop])
  const mixed = targets.some(
    (el) =>
      normalize((el as unknown as Record<string, unknown>)[prop]) !== first,
  )
  return { mixed, value: first }
}

/** "2 Text objects" / "3 objects (Text, Barcode)" for the panel header. */
export function describeSelection(elements: LabelElement[]): string {
  if (!elements.length) return 'Nothing selected'
  const kinds = [...new Set(elements.map((e) => e.type))]
  if (elements.length === 1) return kindLabel(kinds[0]!)
  if (kinds.length === 1) return `${elements.length} ${kindLabel(kinds[0]!)} objects`
  return `${elements.length} objects (${kinds.map(kindLabel).join(', ')})`
}

function kindLabel(type: ElementType): string {
  if (type === 'rect') return 'Box'
  if (type === 'datetime') return 'Date / time'
  if (type === 'rfid') return 'RFID'
  return type.charAt(0).toUpperCase() + type.slice(1)
}
