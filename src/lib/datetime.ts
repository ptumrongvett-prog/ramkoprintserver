import type { DataRow, DateTimeElement } from '../types/label'

/** Julian (YYDDD) day boundary — before this hour still counts as yesterday. */
export const JULIAN_DAY_ROLLOVER_HOUR = 6

/** Calendar date used for labels: before 06:00 local = previous calendar day. */
export function labelCalendarDate(
  now = new Date(),
  rolloverHour = JULIAN_DAY_ROLLOVER_HOUR,
): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (now.getHours() < rolloverHour) {
    d.setDate(d.getDate() - 1)
  }
  return d
}

/** 1-based day of year from local Y/M/D (DST-safe). */
export function dayOfYearLocal(date: Date): number {
  const y = date.getFullYear()
  const start = Date.UTC(y, 0, 1)
  const cur = Date.UTC(y, date.getMonth(), date.getDate())
  return Math.floor((cur - start) / 86_400_000) + 1
}

/** 5-digit Julian date YYDDD — e.g. 1 Jan 2026 → `26001`. */
export function formatJulianYyDdd(date: Date): string {
  const yy = String(date.getFullYear()).slice(-2)
  const ddd = String(dayOfYearLocal(date)).padStart(3, '0')
  return `${yy}${ddd}`
}

/** Live Julian for print/preview (applies 06:00 day rollover). */
export function currentJulianYyDdd(now = new Date()): string {
  return formatJulianYyDdd(labelCalendarDate(now))
}

export function usesJulianDayRollover(format: string): boolean {
  const f = format.trim().toUpperCase()
  return (
    f === 'YYDDD' ||
    f === 'JULIAN' ||
    f.includes('YYDDD') ||
    /\bJULIAN\b/.test(f)
  )
}

/** Format a Date with simple tokens: YYYY YY MM DD DDD HH mm ss YYDDD JULIAN.
 * Also accepts lowercase aliases (yyyy, dd) used in some templates.
 */
export function formatDateTime(date: Date, format: string): string {
  const trimmed = format.trim()
  if (
    trimmed === 'YYDDD' ||
    trimmed === 'JULIAN' ||
    trimmed.toUpperCase() === 'YYDDD' ||
    trimmed.toUpperCase() === 'JULIAN'
  ) {
    return formatJulianYyDdd(date)
  }

  const pad = (n: number, len = 2) => String(n).padStart(len, '0')
  const julian = formatJulianYyDdd(date)
  const tokens: Record<string, string> = {
    YYYY: String(date.getFullYear()),
    yyyy: String(date.getFullYear()),
    YYDDD: julian,
    JULIAN: julian,
    YY: String(date.getFullYear()).slice(-2),
    MM: pad(date.getMonth() + 1),
    DDD: String(dayOfYearLocal(date)).padStart(3, '0'),
    DD: pad(date.getDate()),
    dd: pad(date.getDate()),
    HH: pad(date.getHours()),
    mm: pad(date.getMinutes()),
    ss: pad(date.getSeconds()),
  }
  // Longer tokens first so YYDDD / DDD / YYYY / yyyy win over YY / DD / dd.
  return format.replace(
    /YYYY|yyyy|YYDDD|JULIAN|YY|MM|DDD|DD|dd|HH|mm|ss/g,
    (t) => tokens[t] ?? t,
  )
}

function parseLooseDate(raw: string): Date | null {
  const s = raw.trim()
  if (!s) return null
  // Prefer YYYY-MM-DD / ISO before locale-dependent Date.parse
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/
  const m = s.match(iso)
  if (m) {
    const d = new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      m[4] ? Number(m[4]) : 0,
      m[5] ? Number(m[5]) : 0,
      m[6] ? Number(m[6]) : 0,
    )
    return Number.isNaN(d.getTime()) ? null : d
  }
  // US-style MM/DD/YYYY (and single-digit M/D)
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  if (us) {
    const d = new Date(Number(us[3]), Number(us[1]) - 1, Number(us[2]))
    return Number.isNaN(d.getTime()) ? null : d
  }
  // GS1 YYMMDD
  if (/^\d{6}$/.test(s)) {
    const yy = Number(s.slice(0, 2))
    const year = yy >= 70 ? 1900 + yy : 2000 + yy
    const d = new Date(year, Number(s.slice(2, 4)) - 1, Number(s.slice(4, 6)))
    return Number.isNaN(d.getTime()) ? null : d
  }
  // Already a 5-digit Julian YYDDD — not parseable as calendar here
  const parsed = new Date(s)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** Field keys that can supply a datetime (sourceField, or Req Object name). */
function dateSourceKeys(el: DateTimeElement): string[] {
  const keys: string[] = []
  if (el.sourceField?.trim()) keys.push(el.sourceField.trim())
  if (el.promptReq && el.refName?.trim()) {
    const slug = el.refName
      .trim()
      .toLowerCase()
      .replace(/[^\w]+/g, '_')
      .replace(/^_+|_+$/g, '')
    if (slug && !keys.some((k) => k.toLowerCase() === slug)) keys.push(slug)
  }
  return keys
}

/** Resolve a datetime element to display/print text. */
export function resolveDateTime(
  el: DateTimeElement,
  data: DataRow,
  now = new Date(),
): string {
  const format = el.format || 'YYYY-MM-DD'
  let date = now
  const keys = dateSourceKeys(el)
  let fromField = false
  for (const key of keys) {
    const raw = data[key] ?? data[key.toLowerCase()]
    if (!raw) continue
    const parsed = parseLooseDate(String(raw))
    if (parsed) {
      date = parsed
      fromField = true
      break
    }
  }
  if (!fromField && !keys.length && usesJulianDayRollover(format)) {
    // Print-time Julian: day flips at 06:00, not midnight.
    date = labelCalendarDate(now)
  }
  return formatDateTime(date, format)
}

export const DATETIME_FORMAT_PRESETS = [
  {
    label: 'Julian YYDDD (day @ 6:00 AM)',
    value: 'YYDDD',
  },
  { label: 'YYYY-MM-DD', value: 'YYYY-MM-DD' },
  { label: 'MM/DD/YYYY', value: 'MM/DD/YYYY' },
  { label: 'DD/MM/YYYY', value: 'DD/MM/YYYY' },
  { label: 'YYYY-MM-DD HH:mm', value: 'YYYY-MM-DD HH:mm' },
  { label: 'MM/DD/YYYY HH:mm', value: 'MM/DD/YYYY HH:mm' },
  { label: 'YYMMDD (GS1)', value: 'YYMMDD' },
] as const
