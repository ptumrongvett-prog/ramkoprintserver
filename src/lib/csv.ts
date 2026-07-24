import type { DataRow } from '../types/label'

/** Minimal RFC4180-ish CSV parser (comma, quotes, CRLF/LF). */
export function parseCsv(text: string): { headers: string[]; rows: DataRow[] } {
  const records = splitCsvRecords(text)
  if (records.length === 0) return { headers: [], rows: [] }

  const headers = records[0].map((h) => h.trim()).filter(Boolean)
  if (headers.length === 0) return { headers: [], rows: [] }

  const rows: DataRow[] = []
  for (let i = 1; i < records.length; i++) {
    const cells = records[i]
    if (cells.every((c) => c.trim() === '')) continue
    const row: DataRow = {}
    headers.forEach((h, idx) => {
      row[h] = (cells[idx] ?? '').trim()
    })
    rows.push(row)
  }
  return { headers, rows }
}

function splitCsvRecords(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        cell += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (ch === '\r') {
      // ignore; handle on \n
    } else {
      cell += ch
    }
  }

  if (cell.length || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

export function rowsToCsv(headers: string[], rows: DataRow[]): string {
  const esc = (v: string) => {
    if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`
    return v
  }
  const lines = [headers.map(esc).join(',')]
  for (const row of rows) {
    lines.push(headers.map((h) => esc(row[h] ?? '')).join(','))
  }
  return lines.join('\n') + '\n'
}
