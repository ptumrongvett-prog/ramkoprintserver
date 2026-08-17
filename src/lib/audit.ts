/** Local recent audit trail + typed research events (full history lives on the relay). */

import { setLocalStorageItem } from './localStorageSafe'

export type AuditAction =
  | 'login'
  | 'login_failed'
  | 'logout'
  | 'print'
  | 'reprint'
  | 'save_template'
  | 'save_as_template'
  | 'load_template'
  | 'library_checkin'
  | 'library_checkout'
  | 'import'
  | 'export'
  | 'automation_run'
  | 'erp_fetch'
  | 'permission_denied'
  | 'settings'
  | 'clear_log'
  | 'user_created'

/** Structured print / login extras mirrored into the relay research JSONL. */
export type AuditMeta = {
  labelName?: string
  method?: string
  copies?: number
  serials?: string[]
  printer?: string
  host?: string
  port?: number
  sku?: string
  part?: string
  success?: boolean
  rowsSummary?: string
  hostname?: string
  jobId?: string
  batchId?: string
  /** New account name (action=user_created). Never a password. */
  createdUsername?: string
  createdRole?: string
  createdBy?: string
  /** Who printed — display name from employee roster (or login fallback). */
  operator?: string
  /** Employee number entered at print gate. */
  employeeId?: string
}

export type AuditEntry = {
  id: string
  at: string
  user: string
  role: string
  action: AuditAction
  detail: string
  station?: string
  meta?: AuditMeta
}

const KEY = 'ramko-track-audit-v1'
/** Local recent view only — indefinite history is relay `server/data/audit/*.jsonl`. */
const MAX_LOCAL = 200

export function loadAuditLog(): AuditEntry[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as AuditEntry[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function appendAudit(
  entry: Omit<AuditEntry, 'id' | 'at'>,
): AuditEntry[] {
  const full: AuditEntry = {
    ...entry,
    id: `au_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    at: new Date().toISOString(),
  }
  const next = [full, ...loadAuditLog()].slice(0, MAX_LOCAL)
  try {
    setLocalStorageItem(KEY, JSON.stringify(next))
  } catch {
    // Local recent list is best-effort — relay research log is the durable copy.
  }
  return next
}

/** Clears only this browser’s recent list — never touches the relay research log. */
export function clearAuditLog(): void {
  localStorage.removeItem(KEY)
}

export function exportAuditCsv(entries: AuditEntry[] = loadAuditLog()): string {
  const header =
    'at,user,role,action,detail,station,labelName,method,copies,serials,success'
  const rows = entries.map((e) => {
    const m = e.meta || {}
    return [
      e.at,
      e.user,
      e.role,
      e.action,
      JSON.stringify(e.detail),
      e.station || '',
      m.labelName || '',
      m.method || '',
      m.copies ?? '',
      Array.isArray(m.serials) ? m.serials.join(' ') : '',
      typeof m.success === 'boolean' ? String(m.success) : '',
    ].join(',')
  })
  return [header, ...rows].join('\n')
}

export function summarizePrintRows(
  rows: Record<string, string>[],
): Pick<AuditMeta, 'serials' | 'sku' | 'part' | 'rowsSummary'> {
  const serials = rows
    .map((r) => r.serial || r.Serial || r.SERIAL || '')
    .filter(Boolean)
    .slice(0, 100)
  const first = rows[0] || {}
  const sku = first.sku || first.SKU || first.part_number || first.PartNumber || ''
  const part = first.part || first.Part || first.description || first.Description || ''
  const bits = [`${rows.length} row(s)`]
  if (sku) bits.push(`sku ${sku}`)
  if (part) bits.push(`part ${String(part).slice(0, 40)}`)
  if (serials.length) {
    bits.push(
      serials.length === 1
        ? `serial ${serials[0]}`
        : `serials ${serials[0]}…${serials[serials.length - 1]} (${serials.length})`,
    )
  }
  return {
    serials: serials.length ? serials : undefined,
    sku: sku || undefined,
    part: part ? String(part).slice(0, 120) : undefined,
    rowsSummary: bits.join(' · '),
  }
}
