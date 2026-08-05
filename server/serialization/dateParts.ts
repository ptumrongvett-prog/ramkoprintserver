/** UTC calendar / Julian helpers for segment rendering (injectable `now`). */

export type DateParts = {
  year: number
  month: number
  day: number
  julianDay: number
  julianYear: number
}

export function datePartsUtc(now: Date): DateParts {
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth() + 1
  const day = now.getUTCDate()
  const start = Date.UTC(year, 0, 0)
  const today = Date.UTC(year, month - 1, day)
  const julianDay = Math.floor((today - start) / 86_400_000)
  return { year, month, day, julianDay, julianYear: year }
}

export function formatByDateFormat(
  parts: DateParts,
  dateFormat: string | null | undefined,
  fallback: string,
): string {
  if (!dateFormat) return fallback
  return dateFormat
    .replace(/YYYY/g, String(parts.year))
    .replace(/YY/g, String(parts.year).slice(-2))
    .replace(/MM/g, String(parts.month).padStart(2, '0'))
    .replace(/DD/g, String(parts.day).padStart(2, '0'))
    .replace(/JJJ/g, String(parts.julianDay).padStart(3, '0'))
    .replace(/JDAY/g, String(parts.julianDay).padStart(3, '0'))
}
