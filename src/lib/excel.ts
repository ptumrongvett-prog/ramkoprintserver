import * as XLSX from 'xlsx'
import type { DataRow } from '../types/label'

export function parseSpreadsheet(
  data: ArrayBuffer | string,
  filename = '',
): { headers: string[]; rows: DataRow[] } {
  const lower = filename.toLowerCase()
  if (typeof data === 'string' || lower.endsWith('.csv')) {
    // Let caller use parseCsv for strings; support CSV bytes here too
    if (typeof data !== 'string') {
      const text = new TextDecoder().decode(data)
      return sheetToRows(XLSX.read(text, { type: 'string' }))
    }
    return sheetToRows(XLSX.read(data, { type: 'string' }))
  }

  const wb = XLSX.read(data, { type: 'array' })
  return sheetToRows(wb)
}

function sheetToRows(wb: XLSX.WorkBook): {
  headers: string[]
  rows: DataRow[]
} {
  const name = wb.SheetNames[0]
  if (!name) return { headers: [], rows: [] }
  const sheet = wb.Sheets[name]
  const aoa = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(
    sheet,
    { header: 1, defval: '', raw: false },
  )
  if (!aoa.length) return { headers: [], rows: [] }

  const headers = (aoa[0] || [])
    .map((h) => String(h ?? '').trim())
    .map((h, i) => h || `col_${i + 1}`)

  const rows: DataRow[] = []
  for (let r = 1; r < aoa.length; r++) {
    const line = aoa[r] || []
    if (line.every((c) => String(c ?? '').trim() === '')) continue
    const row: DataRow = {}
    headers.forEach((h, i) => {
      row[h] = String(line[i] ?? '').trim()
    })
    rows.push(row)
  }
  return { headers, rows }
}
