/** Rich print-time forms (BarTender-style data entry lite). */

export type PrintFormFieldType =
  | 'text'
  | 'number'
  | 'select'
  | 'checkbox'
  | 'date'
  | 'textarea'

export type PrintFormField = {
  id: string
  key: string
  label: string
  type: PrintFormFieldType
  required?: boolean
  placeholder?: string
  /** Comma-separated options for select */
  options?: string
  defaultValue?: string
}

const KEY = 'ramko-print-form-v1'

export function defaultPrintForm(): PrintFormField[] {
  return [
    {
      id: 'pf_lot',
      key: 'lot',
      label: 'Lot',
      type: 'text',
      placeholder: 'LOT-42',
    },
    {
      id: 'pf_qty',
      key: 'qty',
      label: 'Copies',
      type: 'number',
      required: true,
      defaultValue: '1',
    },
  ]
}

export function loadPrintForm(): PrintFormField[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultPrintForm()
    const parsed = JSON.parse(raw) as PrintFormField[]
    return Array.isArray(parsed) && parsed.length ? parsed : defaultPrintForm()
  } catch {
    return defaultPrintForm()
  }
}

export function savePrintForm(fields: PrintFormField[]) {
  localStorage.setItem(KEY, JSON.stringify(fields.slice(0, 40)))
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
