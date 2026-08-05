import type { BarcodeElement, DataRow, LabelDocument } from '../types/label'
import { resolveBarcodePayload } from './resolve'

export type PreflightIssue = {
  severity: 'warn' | 'error'
  elementId: string
  message: string
}

const LINEAR: Set<string> = new Set([
  'code128',
  'gs1-128',
  'ean13',
  'ean8',
  'upca',
  'upce',
  'itf14',
  'interleaved2of5',
  'code39',
  'code93',
  'codabar',
  'msi',
  'hibccode128',
  'pharmacode',
  'code32',
])

const TWO_D: Set<string> = new Set([
  'qrcode',
  'gs1qrcode',
  'datamatrix',
  'gs1datamatrix',
  'pdf417',
  'azteccode',
  'maxicode',
  'hibcdatamatrix',
])

/** GS1 / retail guidance: ~10× module quiet zone; we approximate module from width. */
function estimateModuleMm(el: BarcodeElement, textLen: number): number {
  const chars = Math.max(4, textLen)
  if (TWO_D.has(el.symbology)) {
    return Math.min(el.w, el.h) / 32
  }
  // Rough: Code128 needs ~11 modules/char + quiet; spread across width
  return el.w / (chars * 11 + 20)
}

export function runPreflight(
  doc: LabelDocument,
  data: DataRow = doc.sampleData,
): PreflightIssue[] {
  const issues: PreflightIssue[] = []
  const edgeMin = 1 // mm recommended quiet from label edge

  if (doc.dpi < 203) {
    issues.push({
      severity: 'warn',
      elementId: '',
      message: `DPI ${doc.dpi} is below typical thermal (203). Codes may scan poorly.`,
    })
  }

  for (const el of doc.elements) {
    if (el.type !== 'barcode') continue

    const text = resolveBarcodePayload(el.value, data, doc, el.symbology)
    if (!text.trim()) {
      issues.push({
        severity: 'error',
        elementId: el.id,
        message: 'Barcode value is empty after data merge.',
      })
      continue
    }

    const moduleMm = estimateModuleMm(el, text.length)
    const quietNeed = Math.max(0.8, moduleMm * 10)

    if (el.x < quietNeed - 0.05) {
      issues.push({
        severity: 'warn',
        elementId: el.id,
        message: `Left quiet zone ~${el.x.toFixed(1)} mm — aim ≥ ${quietNeed.toFixed(1)} mm from label edge.`,
      })
    }
    const rightGap = doc.size.w - (el.x + el.w)
    if (rightGap < quietNeed - 0.05) {
      issues.push({
        severity: 'warn',
        elementId: el.id,
        message: `Right quiet zone ~${rightGap.toFixed(1)} mm — aim ≥ ${quietNeed.toFixed(1)} mm.`,
      })
    }
    if (el.y < edgeMin) {
      issues.push({
        severity: 'warn',
        elementId: el.id,
        message: `Top edge clearance ${el.y.toFixed(1)} mm — keep ≥ ${edgeMin} mm.`,
      })
    }
    const bottomGap = doc.size.h - (el.y + el.h)
    if (bottomGap < edgeMin) {
      issues.push({
        severity: 'warn',
        elementId: el.id,
        message: `Bottom edge clearance ${bottomGap.toFixed(1)} mm — keep ≥ ${edgeMin} mm.`,
      })
    }

    if (LINEAR.has(el.symbology)) {
      if (el.h < 6) {
        issues.push({
          severity: 'warn',
          elementId: el.id,
          message: `Bar height ${el.h.toFixed(1)} mm is short — retail 1D often ≥ 6–10 mm.`,
        })
      }
      const dotsHigh = (el.h / 25.4) * doc.dpi
      if (dotsHigh < 40) {
        issues.push({
          severity: 'warn',
          elementId: el.id,
          message: `Bar height ≈ ${Math.round(dotsHigh)} dots @ ${doc.dpi} DPI — may fail scan.`,
        })
      }
    }

    if (TWO_D.has(el.symbology)) {
      const side = Math.min(el.w, el.h)
      const dots = (side / 25.4) * doc.dpi
      if (side < 8) {
        issues.push({
          severity: 'warn',
          elementId: el.id,
          message: `2D symbol ${side.toFixed(1)} mm — prefer ≥ 8–12 mm for reliable scan.`,
        })
      }
      if (dots < 40) {
        issues.push({
          severity: 'warn',
          elementId: el.id,
          message: `2D size ≈ ${Math.round(dots)} dots @ ${doc.dpi} DPI — increase size or DPI.`,
        })
      }
    }

    // Module too fine for printer DPI
    const moduleDots = (moduleMm / 25.4) * doc.dpi
    if (moduleDots > 0 && moduleDots < 1.5) {
      issues.push({
        severity: 'error',
        elementId: el.id,
        message: `Estimated module ≈ ${moduleDots.toFixed(1)} dots — widen barcode or raise DPI.`,
      })
    }
  }

  return issues
}

export function issuesForElement(
  issues: PreflightIssue[],
  elementId: string,
): PreflightIssue[] {
  return issues.filter((i) => i.elementId === elementId || i.elementId === '')
}
