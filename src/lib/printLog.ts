export type PrintLogEntry = {
  id: string
  at: string
  labelName: string
  method: 'zpl-download' | 'pdf-batch' | 'tcp' | 'browser-print' | 'watch' | 'api'
  copies: number
  host?: string
  port?: number
  zpl: string
  note?: string
}

const KEY = 'ramko-track-print-log-v1'
const MAX = 100

export function loadPrintLog(): PrintLogEntry[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as PrintLogEntry[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function savePrintLog(entries: PrintLogEntry[]) {
  localStorage.setItem(KEY, JSON.stringify(entries.slice(0, MAX)))
}

export function appendPrintLog(
  entry: Omit<PrintLogEntry, 'id' | 'at'>,
): PrintLogEntry[] {
  const full: PrintLogEntry = {
    ...entry,
    id: `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
  }
  const next = [full, ...loadPrintLog()].slice(0, MAX)
  savePrintLog(next)
  return next
}

export function clearPrintLog() {
  localStorage.removeItem(KEY)
}
