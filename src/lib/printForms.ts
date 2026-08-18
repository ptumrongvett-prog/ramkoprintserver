/** Rich print-time forms (BarTender-style data entry lite). */

import type {
  LabelDocument,
  LabelElement,
  PrintFormField,
} from '../types/label'

export type { PrintFormField, PrintFormFieldType } from '../types/label'

/** Slug for print-form keys from Object name. */
export function promptKeySlug(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^\w]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64)
}

/** Field key for an element marked promptReq. */
export function promptKeyForElement(el: LabelElement): string {
  const fromToken = String(
    'value' in el && el.value != null ? el.value : '',
  ).match(/\{\{\s*([\w.]+)\s*\}\}/)
  if (fromToken?.[1]) return fromToken[1]!
  if (el.refName) return promptKeySlug(el.refName)
  return ''
}

/** Build print prompts from canvas objects with Req (promptReq). */
export function printFormFromElements(doc: LabelDocument): PrintFormField[] {
  const out: PrintFormField[] = []
  const seen = new Set<string>()
  for (const el of doc.elements) {
    if (!el.promptReq) continue
    const key = promptKeyForElement(el)
    if (!key || seen.has(key.toLowerCase())) continue
    seen.add(key.toLowerCase())
    out.push({
      id: `pf_el_${el.id}`,
      key,
      label: (el.refName || key).trim().slice(0, 80) || key,
      type:
        key.toLowerCase() === 'qty' ||
        key.toLowerCase() === 'quantity' ||
        key.toLowerCase() === 'copies'
          ? 'number'
          : 'text',
      required: true,
    })
    if (out.length >= 40) break
  }
  return out
}

const KEY = 'ramko-print-form-v1'

export function defaultPrintForm(): PrintFormField[] {
  return [
    {
      id: 'pf_copies',
      key: 'copies',
      label: 'Labels to print',
      type: 'number',
      required: true,
      defaultValue: '1',
    },
  ]
}

export function normalizePrintForm(raw: unknown): PrintFormField[] {
  if (!Array.isArray(raw)) return []
  const out: PrintFormField[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const f = item as Partial<PrintFormField>
    const key = String(f.key ?? '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 64)
    if (!key) continue
    out.push({
      id: String(f.id || `pf_${key}`).slice(0, 80),
      key,
      label: String(f.label || key).trim().slice(0, 80) || key,
      type: (f.type as PrintFormField['type']) || 'text',
      required: Boolean(f.required),
      placeholder:
        f.placeholder != null ? String(f.placeholder).slice(0, 120) : undefined,
      options: f.options != null ? String(f.options).slice(0, 500) : undefined,
      defaultValue:
        f.defaultValue != null ? String(f.defaultValue).slice(0, 200) : undefined,
    })
    if (out.length >= 40) break
  }
  return out
}

/**
 * Prefer prompts marked on canvas objects (Object name → Req).
 * Else template printForm.
 * Always keep a Labels-to-print (copies) field if none was marked.
 * Never invent demo fields (e.g. Lot) when the label has no Req prompts.
 * Note: `qty` / `quantity` on the canvas mean parts in the box — not copies.
 */
export function printFormForDoc(
  doc: Pick<LabelDocument, 'printForm' | 'elements'> | null | undefined,
): PrintFormField[] {
  const copiesField = defaultPrintForm().find((f) => f.key === 'copies')
  if (doc && Array.isArray(doc.elements)) {
    const fromEls = printFormFromElements(doc as LabelDocument)
    if (fromEls.length) {
      const hasCopies = fromEls.some((f) => {
        const k = f.key.toLowerCase()
        return k === 'copies' || k === 'labels' || k === 'labels_to_print'
      })
      if (hasCopies || !copiesField) return fromEls
      return [...fromEls, copiesField]
    }
  }
  const fromDoc = normalizePrintForm(doc?.printForm)
  if (fromDoc.length) {
    const hasCopies = fromDoc.some((f) => f.key.toLowerCase() === 'copies')
    if (hasCopies || !copiesField) return fromDoc
    return [...fromDoc, copiesField]
  }
  // Blank / no Req → print count only (not station-local demo Lot).
  return copiesField ? [copiesField] : []
}

/** After toggling Req on an element, refresh doc.printForm from the canvas. */
export function withSyncedPrintForm(doc: LabelDocument): LabelDocument {
  const fromEls = printFormFromElements(doc)
  if (!fromEls.length) return { ...doc, printForm: doc.printForm }
  const hasCopies = fromEls.some((f) => {
    const k = f.key.toLowerCase()
    return k === 'copies' || k === 'labels' || k === 'labels_to_print'
  })
  const copiesField = defaultPrintForm().find((f) => f.key === 'copies')
  return {
    ...doc,
    printForm: hasCopies || !copiesField ? fromEls : [...fromEls, copiesField],
  }
}

export function loadPrintForm(): PrintFormField[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultPrintForm()
    const parsed = normalizePrintForm(JSON.parse(raw))
    return parsed.length ? parsed : defaultPrintForm()
  } catch {
    return defaultPrintForm()
  }
}

export function savePrintForm(fields: PrintFormField[]) {
  localStorage.setItem(KEY, JSON.stringify(normalizePrintForm(fields).slice(0, 40)))
}

export function newFormField(): PrintFormField {
  const n = Date.now().toString(36)
  return {
    id: `pf_${n}`,
    key: `field_${n}`,
    label: 'New field',
    type: 'text',
  }
}

export function validateFormValues(
  fields: PrintFormField[],
  values: Record<string, string>,
): string | null {
  for (const f of fields) {
    if (!f.required) continue
    const v = (values[f.key] ?? '').trim()
    if (!v) return `“${f.label}” is required`
    if (f.type === 'number' && Number.isNaN(Number(v))) {
      return `“${f.label}” must be a number`
    }
  }
  return null
}

export function initialFormValues(fields: PrintFormField[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of fields) {
    if (f.type === 'checkbox') {
      out[f.key] = f.defaultValue === 'true' ? 'true' : 'false'
    } else {
      out[f.key] = f.defaultValue ?? (f.key === 'qty' ? '1' : '')
    }
  }
  return out
}
