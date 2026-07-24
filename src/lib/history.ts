import type { LabelDocument } from '../types/label'

const MAX_HISTORY = 60

export type DocHistory = {
  past: LabelDocument[]
  present: LabelDocument
  future: LabelDocument[]
}

export function createHistory(present: LabelDocument): DocHistory {
  return { past: [], present, future: [] }
}

export function commit(
  history: DocHistory,
  next: LabelDocument,
  opts?: { record?: boolean },
): DocHistory {
  if (opts?.record === false) {
    return { ...history, present: next }
  }
  const past = [...history.past, cloneDoc(history.present)]
  if (past.length > MAX_HISTORY) past.shift()
  return { past, present: next, future: [] }
}

export function undo(history: DocHistory): DocHistory {
  if (!history.past.length) return history
  const past = [...history.past]
  const previous = past.pop()!
  return {
    past,
    present: previous,
    future: [cloneDoc(history.present), ...history.future],
  }
}

export function redo(history: DocHistory): DocHistory {
  if (!history.future.length) return history
  const [next, ...future] = history.future
  return {
    past: [...history.past, cloneDoc(history.present)],
    present: next,
    future,
  }
}

export function canUndo(history: DocHistory): boolean {
  return history.past.length > 0
}

export function canRedo(history: DocHistory): boolean {
  return history.future.length > 0
}

function cloneDoc(doc: LabelDocument): LabelDocument {
  return structuredClone(doc)
}
