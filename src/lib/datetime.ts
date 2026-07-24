import type { DataRow, DateTimeElement } from '../types/label'

/** Format a Date with simple tokens: YYYY YY MM DD HH mm ss. */
export function formatDateTime(date: Date, format: string): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, '0')
  const tokens: Record<string, string> = {
    YYYY: String(date.getFullYear()),
    YY: String(date.getFullYear()).slice(-2),
    MM: pad(date.getMonth() + 1),
    DD: pad(date.getDate()),
    HH: pad(date.getHours()),
    mm: pad(date.getMinutes()),
    ss: pad(date.getSeconds()),
  }
  return format.replace(/YYYY|YY|MM|DD|HH|mm|ss/g, (t) => tokens[t] ?? t)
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
  // GS1 YYMMDD
  if (/^\d{6}$/.test(s)) {
    const yy = Number(s.slice(0, 2))
    const year = yy >= 70 ? 1900 + yy : 2000 + yy
    const d = new Date(year, Number(s.slice(2, 4)) - 1, Number(s.slice(4, 6)))
    return Number.isNaN(d.getTime()) ? null : d
  }
  const parsed = new Date(s)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** Resolve a datetime element to display/print text. */
export function resolveDateTime(
  el: DateTimeElement,
  data: DataRow,
  now = new Date(),
): string {
  let date = now
  if (el.sourceField) {
    const raw = data[el.sourceField]
    if (raw) {
      const parsed = parseLooseDate(raw)
      if (parsed) date = parsed
    }
  }
  return formatDateTime(date, el.format || 'YYYY-MM-DD')
}

export const DATETIME_FORMAT_PRESETS = [
  { label: 'YYYY-MM-DD', value: 'YYYY-MM-DD' },
  { label: 'MM/DD/YYYY', value: 'MM/DD/YYYY' },
  { label: 'DD/MM/YYYY', value: 'DD/MM/YYYY' },
  { label: 'YYYY-MM-DD HH:mm', value: 'YYYY-MM-DD HH:mm' },
  { label: 'MM/DD/YYYY HH:mm', value: 'MM/DD/YYYY HH:mm' },
  { label: 'YYMMDD (GS1)', value: 'YYMMDD' },
] as const
