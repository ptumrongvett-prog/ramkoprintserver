import type { DataRow } from '../types/label'

/** Soft cap for the Copies field — printer ^PQ / TSPL PRINT handle the repeat. */
export const MAX_PRINT_COPIES = 9999

export function parsePrintCopies(qtyStr: string): number {
  const n = Math.floor(Number(qtyStr))
  if (!Number.isFinite(n) || n < 1) return 1
  return Math.min(MAX_PRINT_COPIES, n)
}

/** Stable key so consecutive identical labels can collapse into one print qty. */
export function dataRowKey(row: DataRow): string {
  const keys = Object.keys(row).sort()
  let out = ''
  for (const k of keys) {
    out += `${k}=${row[k] ?? ''}\0`
  }
  return out
}

export type RowRun = { row: DataRow; qty: number }

/** Collapse consecutive identical rows → one row + quantity. */
export function collapseIdenticalRowRuns(rows: DataRow[]): RowRun[] {
  const runs: RowRun[] = []
  for (const row of rows) {
    const key = dataRowKey(row)
    const last = runs[runs.length - 1]
    if (last && dataRowKey(last.row) === key) {
      last.qty += 1
    } else {
      runs.push({ row, qty: 1 })
    }
  }
  return runs
}
