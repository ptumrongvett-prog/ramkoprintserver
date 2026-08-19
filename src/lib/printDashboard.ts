/**
 * Aggregate research-audit print events into a “who printed how many today” view.
 */

import type { AuditEntry } from './audit'

export type PersonPrintRow = {
  /** Display key (employee name preferred). */
  person: string
  employeeId?: string
  /** Successful label count (sum of meta.copies). */
  labels: number
  /** Successful print jobs. */
  jobs: number
  /** Failed print attempts. */
  failedJobs: number
  /** Labels on failed jobs (if copies recorded). */
  failedLabels: number
  /** Last successful print ISO time. */
  lastAt?: string
  /** Top labels this person printed today. */
  byLabel: { label: string; labels: number; jobs: number }[]
}

export type TodayPrintSummary = {
  /** Local calendar day start (ISO). */
  since: string
  /** Local day label e.g. 2026-08-18 */
  dayLabel: string
  totalLabels: number
  totalJobs: number
  failedJobs: number
  people: PersonPrintRow[]
  byLabel: { label: string; labels: number; jobs: number }[]
  entryCount: number
}

/** Start of local calendar day as ISO (for research `since=`). */
export function startOfLocalDayIso(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return d.toISOString()
}

export function localDayLabel(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function isPrintAction(action: string): boolean {
  return action === 'print' || action === 'reprint'
}

function personKey(entry: AuditEntry): { person: string; employeeId?: string } {
  const m = entry.meta || {}
  const emp = m.employeeId?.trim()
  const op = m.operator?.trim()
  if (op) return { person: op, employeeId: emp || undefined }
  const user = (entry.user || 'unknown').trim() || 'unknown'
  return { person: user, employeeId: emp || undefined }
}

function copiesOf(entry: AuditEntry): number {
  const c = entry.meta?.copies
  if (typeof c === 'number' && Number.isFinite(c) && c > 0) return Math.floor(c)
  // Successful job with missing copies → count as 1 so the row still shows.
  if (entry.meta?.success !== false) return 1
  return 0
}

/**
 * Build today’s dashboard from research (or local) audit entries.
 * Only print / reprint actions; groups by operator name when present.
 */
export function summarizeTodayPrints(
  entries: AuditEntry[],
  now = new Date(),
): TodayPrintSummary {
  const since = startOfLocalDayIso(now)
  const dayLabel = localDayLabel(now)
  const prints = entries.filter(
    (e) => isPrintAction(e.action) && e.at && e.at >= since,
  )

  const peopleMap = new Map<
    string,
    PersonPrintRow & { labelMap: Map<string, { labels: number; jobs: number }> }
  >()
  const labelMap = new Map<string, { labels: number; jobs: number }>()

  let totalLabels = 0
  let totalJobs = 0
  let failedJobs = 0

  for (const e of prints) {
    const ok = e.meta?.success !== false
    const copies = copiesOf(e)
    const { person, employeeId } = personKey(e)
    const key = `${(employeeId || '').toLowerCase()}::${person.toLowerCase()}`
    let row = peopleMap.get(key)
    if (!row) {
      row = {
        person,
        employeeId,
        labels: 0,
        jobs: 0,
        failedJobs: 0,
        failedLabels: 0,
        byLabel: [],
        labelMap: new Map(),
      }
      peopleMap.set(key, row)
    }
    if (employeeId && !row.employeeId) row.employeeId = employeeId

    const labelName = (e.meta?.labelName || 'Unknown label').trim() || 'Unknown label'

    if (ok) {
      totalJobs += 1
      totalLabels += copies
      row.jobs += 1
      row.labels += copies
      if (!row.lastAt || e.at > row.lastAt) row.lastAt = e.at
      const pl = row.labelMap.get(labelName) || { labels: 0, jobs: 0 }
      pl.jobs += 1
      pl.labels += copies
      row.labelMap.set(labelName, pl)
      const gl = labelMap.get(labelName) || { labels: 0, jobs: 0 }
      gl.jobs += 1
      gl.labels += copies
      labelMap.set(labelName, gl)
    } else {
      failedJobs += 1
      row.failedJobs += 1
      row.failedLabels += copies
    }
  }

  const people: PersonPrintRow[] = [...peopleMap.values()]
    .map(({ labelMap: lm, ...rest }) => ({
      ...rest,
      byLabel: [...lm.entries()]
        .map(([label, v]) => ({ label, labels: v.labels, jobs: v.jobs }))
        .sort((a, b) => b.labels - a.labels || a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => b.labels - a.labels || a.person.localeCompare(b.person))

  const byLabel = [...labelMap.entries()]
    .map(([label, v]) => ({ label, labels: v.labels, jobs: v.jobs }))
    .sort((a, b) => b.labels - a.labels || a.label.localeCompare(b.label))

  return {
    since,
    dayLabel,
    totalLabels,
    totalJobs,
    failedJobs,
    people,
    byLabel,
    entryCount: prints.length,
  }
}
