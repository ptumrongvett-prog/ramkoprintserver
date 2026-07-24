/**
 * FDA UDI + EU MDR helper pack.
 * Builds Device Identifier (DI) + Production Identifier (PI) GS1 strings
 * and GUDID-friendly field maps. Not a GUDID submission client.
 */

import {
  buildGs1String,
  normalizeGtin14,
  parseGs1String,
  validateGs1String,
  type Gs1Part,
} from './gs1'
import type { DataRow } from '../types/label'

export type UdiRegime = 'fda' | 'eu-mdr' | 'both'

export type UdiFields = {
  /** Device Identifier — usually GTIN-14 */
  di: string
  lot?: string
  serial?: string
  expiryYymmdd?: string
  mfgYymmdd?: string
  /** Optional manufacturing date AI 11 */
  useMfgDate?: boolean
}

export type UdiBuildResult = {
  ok: boolean
  /** Human-readable (01)…(17)…(10)…(21)… */
  hri: string
  /** Same without parentheses (for some scanners) */
  compact: string
  di: string
  errors: string[]
  warnings: string[]
  gudid: Record<string, string>
}

/** YYMMDD → rough ISO date for exports (day as-is). */
export function yymmddToIso(yymmdd: string): string {
  const d = yymmdd.replace(/\D/g, '')
  if (d.length !== 6) return yymmdd
  const yy = Number(d.slice(0, 2))
  const year = yy >= 70 ? 1900 + yy : 2000 + yy
  return `${year}-${d.slice(2, 4)}-${d.slice(4, 6)}`
}

export function buildUdi(fields: UdiFields, regime: UdiRegime = 'both'): UdiBuildResult {
  const errors: string[] = []
  const warnings: string[] = []
  const gtin = normalizeGtin14(fields.di)
  if (!gtin.ok && gtin.message) errors.push(gtin.message)
  const di = gtin.gtin

  const parts: Gs1Part[] = [{ ai: '01', value: di }]
  if (fields.expiryYymmdd?.trim()) {
    parts.push({ ai: '17', value: fields.expiryYymmdd.replace(/\D/g, '').slice(0, 6) })
  }
  if (fields.useMfgDate && fields.mfgYymmdd?.trim()) {
    parts.push({ ai: '11', value: fields.mfgYymmdd.replace(/\D/g, '').slice(0, 6) })
  }
  if (fields.lot?.trim()) parts.push({ ai: '10', value: fields.lot.trim() })
  if (fields.serial?.trim()) parts.push({ ai: '21', value: fields.serial.trim() })

  if (regime === 'fda' || regime === 'both') {
    if (!fields.lot?.trim() && !fields.serial?.trim() && !fields.expiryYymmdd?.trim()) {
      warnings.push('FDA UDI: add at least one PI (lot, serial, or expiry)')
    }
  }
  if (regime === 'eu-mdr' || regime === 'both') {
    if (!fields.serial?.trim() && !fields.lot?.trim()) {
      warnings.push('EU MDR: lot or serial recommended on the label')
    }
  }

  const built = buildGs1String(parts)
  errors.push(...built.errors)
  const hri = built.text
  const compact = hri.replace(/[()]/g, '')

  const gudid: Record<string, string> = {
    deviceIdentifier: di,
    issuingAgency: 'GS1',
    lotNumber: fields.lot?.trim() ?? '',
    serialNumber: fields.serial?.trim() ?? '',
    expirationDate: fields.expiryYymmdd
      ? yymmddToIso(fields.expiryYymmdd)
      : '',
    manufacturingDate: fields.mfgYymmdd
      ? yymmddToIso(fields.mfgYymmdd)
      : '',
    udiPi: hri,
    regime,
  }

  return {
    ok: errors.length === 0 && Boolean(di),
    hri,
    compact,
    di,
    errors,
    warnings,
    gudid,
  }
}

/** Map sample/batch row → UDI fields (common Ramko keys). */
export function udiFromRow(row: DataRow): UdiFields {
  return {
    di: row.gtin || row.di || row.udi_di || '',
    lot: row.lot || row.batch || '',
    serial: row.serial || row.sn || '',
    expiryYymmdd: (row.expiry || row.exp || '').replace(/\D/g, '').slice(0, 6),
    mfgYymmdd: (row.mfg || row.production || '').replace(/\D/g, '').slice(0, 6),
    useMfgDate: Boolean(row.mfg || row.production),
  }
}

export function validateUdiString(hri: string) {
  const v = validateGs1String(hri)
  const parsed = parseGs1String(hri)
  const hasDi = parsed.parts.some((p) => p.ai === '01')
  const errors = [...v.errors]
  if (!hasDi) errors.push('UDI requires AI (01) Device Identifier / GTIN')
  return { ok: errors.length === 0, errors, parts: parsed.parts }
}

export function udiSampleData(): DataRow {
  return {
    product_name: 'Sterile Catheter Kit',
    sku: 'CAT-440',
    gtin: '00012345678905',
    lot: 'L2026A01',
    serial: 'SN000042',
    expiry: '280630',
    mfg: '260101',
    udi: '',
  }
}
