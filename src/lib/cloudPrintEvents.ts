/**
 * Cloud print history (Firestore `printEvents`) — who printed, when, how many.
 * Used by Govern → Today. Append-only; free-tier friendly for plant volume.
 */
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  serverTimestamp,
  where,
  type Firestore,
} from 'firebase/firestore'
import { getDb } from './firebaseApp'
import {
  localDayLabel,
  startOfLocalDayIso,
  type PersonPrintRow,
  type TodayPrintSummary,
} from './printDashboard'

const EVENTS = 'printEvents'

export type CloudPrintEvent = {
  id?: string
  templateId: string
  templateName: string
  station: string
  /** Display name (employee “Name (#id)” or login fallback). */
  user: string
  employeeId?: string
  copies: number
  method: string
  success: boolean
  action: 'print' | 'reprint'
  serials?: string[]
  printer?: string
  sku?: string
  part?: string
  note?: string
  /** Client ISO time (queryable). */
  atIso: string
}

export type CloudPrintEventInput = Omit<CloudPrintEvent, 'id' | 'atIso'> & {
  atIso?: string
}

/** Append one print/reprint row to Firestore (best-effort from the browser). */
export async function recordCloudPrintEvent(
  event: CloudPrintEventInput,
  db: Firestore = getDb(),
): Promise<string> {
  const templateId = String(event.templateId || '').trim() || 'ad-hoc'
  const ref = doc(collection(db, EVENTS))
  const atIso = event.atIso || new Date().toISOString()
  await setDoc(ref, {
    templateId: templateId.slice(0, 120),
    templateName: String(event.templateName || '').slice(0, 120),
    station: String(event.station || '').slice(0, 80),
    user: String(event.user || 'unknown').slice(0, 120),
    employeeId: event.employeeId
      ? String(event.employeeId).slice(0, 40)
      : '',
    copies: Math.max(0, Math.floor(Number(event.copies) || 0)),
    method: String(event.method || '').slice(0, 40),
    success: Boolean(event.success),
    action: event.action === 'reprint' ? 'reprint' : 'print',
    serials: Array.isArray(event.serials)
      ? event.serials.map(String).slice(0, 500)
      : [],
    printer: event.printer ? String(event.printer).slice(0, 80) : '',
    sku: event.sku ? String(event.sku).slice(0, 80) : '',
    part: event.part ? String(event.part).slice(0, 80) : '',
    note: event.note ? String(event.note).slice(0, 240) : '',
    at: serverTimestamp(),
    atIso,
  })
  return ref.id
}

/** Load today’s (or since) print events from Firestore for the plant dashboard. */
export async function fetchCloudPrintEventsSince(
  sinceIso: string,
  opts?: { limit?: number },
  db: Firestore = getDb(),
): Promise<CloudPrintEvent[]> {
  const since = String(sinceIso || '').trim()
  if (!since) return []
  const max = Math.min(Math.max(opts?.limit ?? 2000, 1), 5000)
  const q = query(
    collection(db, EVENTS),
    where('atIso', '>=', since),
    orderBy('atIso', 'desc'),
    limit(max),
  )
  const snap = await getDocs(q)
  return snap.docs.map((d) => {
    const raw = d.data() as Record<string, unknown>
    return {
      id: d.id,
      templateId: String(raw.templateId || ''),
      templateName: String(raw.templateName || ''),
      station: String(raw.station || ''),
      user: String(raw.user || 'unknown'),
      employeeId: raw.employeeId ? String(raw.employeeId) : undefined,
      copies: Math.max(0, Math.floor(Number(raw.copies) || 0)),
      method: String(raw.method || ''),
      success: raw.success !== false,
      action: raw.action === 'reprint' ? 'reprint' : 'print',
      serials: Array.isArray(raw.serials)
        ? raw.serials.map(String)
        : undefined,
      printer: raw.printer ? String(raw.printer) : undefined,
      sku: raw.sku ? String(raw.sku) : undefined,
      part: raw.part ? String(raw.part) : undefined,
      note: raw.note ? String(raw.note) : undefined,
      atIso: String(raw.atIso || ''),
    }
  })
}

/** Aggregate cloud events into the same Today summary shape as research audit. */
export function summarizeCloudPrintEvents(
  events: CloudPrintEvent[],
  now = new Date(),
): TodayPrintSummary {
  const since = startOfLocalDayIso(now)
  const dayLabel = localDayLabel(now)
  const prints = events.filter((e) => e.atIso && e.atIso >= since)

  const peopleMap = new Map<
    string,
    PersonPrintRow & { labelMap: Map<string, { labels: number; jobs: number }> }
  >()
  const labelMap = new Map<string, { labels: number; jobs: number }>()

  let totalLabels = 0
  let totalJobs = 0
  let failedJobs = 0

  for (const e of prints) {
    const ok = e.success !== false
    const copies =
      e.copies > 0 ? e.copies : ok ? 1 : 0
    const person = (e.user || 'unknown').trim() || 'unknown'
    const employeeId = e.employeeId?.trim() || undefined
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

    const labelName =
      (e.templateName || 'Unknown label').trim() || 'Unknown label'

    if (ok) {
      totalJobs += 1
      totalLabels += copies
      row.jobs += 1
      row.labels += copies
      if (!row.lastAt || e.atIso > row.lastAt) row.lastAt = e.atIso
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
