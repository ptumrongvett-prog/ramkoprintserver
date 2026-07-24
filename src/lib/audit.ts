/** Local audit trail (who / what / when) — foundation for Enterprise compliance. */

export type AuditAction =
  | 'login'
  | 'logout'
  | 'print'
  | 'reprint'
  | 'save_template'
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

export type AuditEntry = {
  id: string
  at: string
  user: string
  role: string
  action: AuditAction
  detail: string
}

const KEY = 'ramko-track-audit-v1'
const MAX = 500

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
  const next = [full, ...loadAuditLog()].slice(0, MAX)
  localStorage.setItem(KEY, JSON.stringify(next))
  return next
}

export function clearAuditLog(): void {
  localStorage.removeItem(KEY)
}

export function exportAuditCsv(entries: AuditEntry[] = loadAuditLog()): string {
  const header = 'at,user,role,action,detail'
  const rows = entries.map((e) =>
    [e.at, e.user, e.role, e.action, JSON.stringify(e.detail)].join(','),
  )
  return [header, ...rows].join('\n')
}
