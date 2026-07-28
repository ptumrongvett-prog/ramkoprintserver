import type { LabelDocument } from '../types/label'

const KEY = 'ramko-track-working-doc-v1'
const META_KEY = 'ramko-track-working-meta-v1'

export type WorkingMeta = {
  leftTab?: 'design' | 'data' | 'govern'
  selectedIds?: string[]
  /** Open library source — Controlled checkouts + exclusive print lock session. */
  activeSource?: {
    templateId: string
    controlled: boolean
    mode: 'edit' | 'readonly'
    checkoutSessionId?: string
    checkedOutBy?: string
    printSessionId?: string
    printLockOk?: boolean
    printLockedBy?: string
  } | null
}

function isLabelDocument(v: unknown): v is LabelDocument {
  if (!v || typeof v !== 'object') return false
  const d = v as Partial<LabelDocument>
  return (
    d.version === 1 &&
    typeof d.name === 'string' &&
    Array.isArray(d.elements) &&
    !!d.size &&
    typeof d.size.w === 'number' &&
    typeof d.size.h === 'number' &&
    typeof d.dpi === 'number' &&
    !!d.sampleData &&
    typeof d.sampleData === 'object'
  )
}

export function loadWorkingDocument(): LabelDocument | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isLabelDocument(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function saveWorkingDocument(doc: LabelDocument): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(doc))
  } catch {
    // Quota / private mode — ignore; in-memory edit still works.
  }
}

export function loadWorkingMeta(): WorkingMeta {
  try {
    const raw = localStorage.getItem(META_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as WorkingMeta
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function saveWorkingMeta(meta: WorkingMeta): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta))
  } catch {
    // ignore
  }
}
