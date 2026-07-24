/**
 * Reliability: durable print queue with retries.
 * Jobs survive refresh; worker drains with backoff.
 */

export type QueueJob = {
  id: string
  createdAt: string
  labelName: string
  payload: string
  lang: 'zpl' | 'tspl'
  host: string
  port: number
  attempts: number
  maxAttempts: number
  status: 'pending' | 'running' | 'done' | 'failed'
  lastError?: string
  nextAttemptAt?: string
}

const KEY = 'ramko-track-print-queue-v1'

export function loadQueue(): QueueJob[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as QueueJob[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveQueue(jobs: QueueJob[]) {
  localStorage.setItem(KEY, JSON.stringify(jobs.slice(0, 200)))
}

export function enqueuePrint(job: Omit<QueueJob, 'id' | 'createdAt' | 'attempts' | 'status'>): QueueJob {
  const full: QueueJob = {
    ...job,
    id: `qj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: 'pending',
  }
  saveQueue([full, ...loadQueue()])
  return full
}

export function updateJob(id: string, patch: Partial<QueueJob>) {
  saveQueue(loadQueue().map((j) => (j.id === id ? { ...j, ...patch } : j)))
}

export function clearDoneJobs() {
  saveQueue(loadQueue().filter((j) => j.status === 'pending' || j.status === 'running'))
}

export function queueStats() {
  const q = loadQueue()
  return {
    pending: q.filter((j) => j.status === 'pending').length,
    failed: q.filter((j) => j.status === 'failed').length,
    done: q.filter((j) => j.status === 'done').length,
    total: q.length,
  }
}

/** Exponential backoff schedule (seconds). */
export function backoffSeconds(attempts: number): number {
  return Math.min(300, Math.pow(2, Math.max(0, attempts)) * 2)
}
