/**
 * localStorage helpers that free disposable caches when the ~5MB quota is full
 * so critical keys (session, users) can still be written.
 */

/** Safe to delete — rebuildable caches / local-only logs (not passwords). */
const DISPOSABLE_KEYS = [
  'ramko-track-audit-v1',
  'ramko-track-tt-items-v1',
  'ramko-track-tt-events-v1',
  'ramko-parts-catalog-v1',
  'ramko-track-print-log-v1',
  'ramko-track-print-queue-v1',
  'ramko-track-working-doc-v1',
  'ramko-track-working-meta-v1',
  'ramko-fs01-templates-sync-v1',
  'ramko-google-sheets-user-queue-v1',
] as const

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { name?: string; code?: number; message?: string }
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    /exceeded the quota/i.test(String(e.message || ''))
  )
}

/** Remove largest disposable keys first. Returns how many keys removed. */
export function pruneDisposableLocalStorage(): number {
  if (typeof localStorage === 'undefined') return 0
  const ranked = DISPOSABLE_KEYS.map((key) => ({
    key,
    size: (localStorage.getItem(key) || '').length,
  }))
    .filter((r) => r.size > 0)
    .sort((a, b) => b.size - a.size)

  let removed = 0
  for (const { key } of ranked) {
    try {
      localStorage.removeItem(key)
      removed++
    } catch {
      /* ignore */
    }
  }
  return removed
}

/**
 * setItem with one automatic prune+retry on QuotaExceededError.
 * Throws a clearer Error if still full after pruning.
 */
export function setLocalStorageItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
    return
  } catch (err) {
    if (!isQuotaError(err)) throw err
  }
  pruneDisposableLocalStorage()
  try {
    localStorage.setItem(key, value)
  } catch (err) {
    if (isQuotaError(err)) {
      throw new Error(
        'Browser storage is full — clear site data for this page (Application → Local Storage), then try again.',
      )
    }
    throw err
  }
}
