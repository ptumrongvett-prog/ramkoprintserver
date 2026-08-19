import type { DataRow, LabelDocument, LabelElement, VisibilityRule } from '../types/label'

export function evaluateVisibility(
  rule: VisibilityRule | undefined,
  data: DataRow,
): boolean {
  if (!rule?.field) return true
  const raw = data[rule.field] ?? ''
  const v = rule.value ?? ''
  switch (rule.op) {
    case 'eq':
      return raw === v
    case 'neq':
      return raw !== v
    case 'contains':
      return raw.toLowerCase().includes(v.toLowerCase())
    case 'empty':
      return raw.trim() === ''
    case 'notEmpty':
      return raw.trim() !== ''
    default:
      return true
  }
}

export function isElementVisible(el: LabelElement, data: DataRow): boolean {
  if (el.hideOnPrint) return false
  return evaluateVisibility(el.visibleWhen, data)
}

/**
 * Canvas / designer visibility — print-hidden objects stay on screen (dimmed)
 * so operators can still edit them; only data rules hide them here.
 */
export function isElementVisibleOnCanvas(
  el: LabelElement,
  data: DataRow,
): boolean {
  return evaluateVisibility(el.visibleWhen, data)
}

export function visibleElements(
  elements: LabelElement[],
  data: DataRow,
): LabelElement[] {
  return elements.filter((el) => isElementVisible(el, data))
}

/** Document with only elements that pass Intelligent Template rules for this row. */
export function documentForRow(
  doc: LabelDocument,
  data: DataRow,
): LabelDocument {
  return { ...doc, elements: visibleElements(doc.elements, data) }
}

export function describeRule(rule: VisibilityRule | undefined): string {
  if (!rule?.field) return 'Always visible'
  switch (rule.op) {
    case 'eq':
      return `Show when ${rule.field} = “${rule.value ?? ''}”`
    case 'neq':
      return `Show when ${rule.field} ≠ “${rule.value ?? ''}”`
    case 'contains':
      return `Show when ${rule.field} contains “${rule.value ?? ''}”`
    case 'empty':
      return `Show when ${rule.field} is empty`
    case 'notEmpty':
      return `Show when ${rule.field} is not empty`
  }
}
