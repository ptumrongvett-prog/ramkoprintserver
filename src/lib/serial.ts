import type { DataRow, LabelDocument, SerialConfig } from '../types/label'

export function applySerial(
  base: DataRow,
  serial: SerialConfig | undefined,
  index: number,
): DataRow {
  if (!serial) return { ...base }
  const n = serial.start + index * serial.step
  let value: string
  if (serial.kind === 'alpha') {
    value = toAlpha(n).padStart(serial.pad, 'A')
  } else {
    value = String(Math.max(0, n)).padStart(serial.pad, '0')
  }
  if (serial.prefix) value = `${serial.prefix}${value}`
  return { ...base, [serial.field]: value }
}

function toAlpha(n: number): string {
  // 1 -> A, 26 -> Z, 27 -> AA …
  let x = Math.max(1, n)
  let out = ''
  while (x > 0) {
    x--
    out = String.fromCharCode(65 + (x % 26)) + out
    x = Math.floor(x / 26)
  }
  return out
}

/** Merge sample defaults + CSV row + serial for label index. */
export function buildRowData(
  doc: LabelDocument,
  row: DataRow | undefined,
  index: number,
): DataRow {
  return applySerial({ ...doc.sampleData, ...(row ?? {}) }, doc.serial, index)
}
