/**
 * Cloud bug reports (Firestore `bugReports`) — floor “Report bug” button.
 * Append-only; Govern → Bugs lists recent rows for admin.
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
  type Firestore,
} from 'firebase/firestore'
import { getDb } from './firebaseApp'

const COLLECTION = 'bugReports'

export type BugCategory = 'print' | 'layout' | 'parts' | 'login' | 'other'

export type CloudBugReport = {
  id?: string
  message: string
  category: BugCategory
  station: string
  user: string
  role?: string
  templateName?: string
  templateId?: string
  part?: string
  pageUrl?: string
  userAgent?: string
  /** Client ISO time (queryable). */
  atIso: string
}

export type CloudBugReportInput = Omit<CloudBugReport, 'id' | 'atIso'> & {
  atIso?: string
}

export async function submitCloudBugReport(
  input: CloudBugReportInput,
  db: Firestore = getDb(),
): Promise<string> {
  const message = String(input.message || '').trim()
  if (!message) throw new Error('Describe the bug before sending')
  const ref = doc(collection(db, COLLECTION))
  const atIso = input.atIso || new Date().toISOString()
  const category: BugCategory =
    input.category === 'print' ||
    input.category === 'layout' ||
    input.category === 'parts' ||
    input.category === 'login'
      ? input.category
      : 'other'
  await setDoc(ref, {
    message: message.slice(0, 2000),
    category,
    station: String(input.station || '').slice(0, 80),
    user: String(input.user || 'unknown').slice(0, 120),
    role: input.role ? String(input.role).slice(0, 40) : '',
    templateName: input.templateName
      ? String(input.templateName).slice(0, 120)
      : '',
    templateId: input.templateId
      ? String(input.templateId).slice(0, 120)
      : '',
    part: input.part ? String(input.part).slice(0, 80) : '',
    pageUrl: input.pageUrl ? String(input.pageUrl).slice(0, 240) : '',
    userAgent: input.userAgent ? String(input.userAgent).slice(0, 240) : '',
    at: serverTimestamp(),
    atIso,
  })
  return ref.id
}

/** Newest first — for Govern → Bugs. */
export async function fetchRecentBugReports(
  opts?: { limit?: number },
  db: Firestore = getDb(),
): Promise<CloudBugReport[]> {
  const max = Math.min(Math.max(opts?.limit ?? 50, 1), 200)
  const q = query(
    collection(db, COLLECTION),
    orderBy('atIso', 'desc'),
    limit(max),
  )
  const snap = await getDocs(q)
  return snap.docs.map((d) => {
    const raw = d.data() as Record<string, unknown>
    const cat = String(raw.category || 'other')
    return {
      id: d.id,
      message: String(raw.message || ''),
      category:
        cat === 'print' ||
        cat === 'layout' ||
        cat === 'parts' ||
        cat === 'login'
          ? cat
          : 'other',
      station: String(raw.station || ''),
      user: String(raw.user || 'unknown'),
      role: raw.role ? String(raw.role) : undefined,
      templateName: raw.templateName
        ? String(raw.templateName)
        : undefined,
      templateId: raw.templateId ? String(raw.templateId) : undefined,
      part: raw.part ? String(raw.part) : undefined,
      pageUrl: raw.pageUrl ? String(raw.pageUrl) : undefined,
      userAgent: raw.userAgent ? String(raw.userAgent) : undefined,
      atIso: String(raw.atIso || ''),
    }
  })
}
