import type { LabelDocument } from '../../types/label'
import { matchStockId } from '../zebraStocks'
import { fitDocumentLayout } from '../reflowLabel'
import { slugImportName } from './bartenderMap'
import {
  dotsToMm,
  layoutImportedObjects,
  type ImportedObject,
} from './layoutImported'
import type { BtxmlImportResult } from './btxml'

export function importZpl(text: string, fileName: string): BtxmlImportResult {
  const warnings: string[] = []
  const dpi = parseInt(/^MD30(\d+)/m.exec(text)?.[1] ?? '', 10) || 203
  const pw = parseInt(/\^PW(\d+)/.exec(text)?.[1] ?? '', 10)
  const ll = parseInt(/\^LL(\d+)/.exec(text)?.[1] ?? '', 10)
  const w = pw ? dotsToMm(pw, dpi) : 101.6
  const h = ll ? dotsToMm(ll, dpi) : 50.8
  const size = { w, h }

  if (!pw || !ll) {
    warnings.push(
      'ZPL missing ^PW/^LL — label size estimated. Set size in Inspector if needed.',
    )
  }

  const objects: ImportedObject[] = []
  const parts = text.split(/\^FO/)
  for (let pi = 1; pi < parts.length; pi++) {
    const part = parts[pi]!
    const coord = /^(\d+),(\d+)/.exec(part)
    if (!coord) continue
    const x = dotsToMm(parseInt(coord[1]!, 10), dpi)
    const y = dotsToMm(parseInt(coord[2]!, 10), dpi)
    const block = part.slice(coord[0].length)

    const fd = /\^FD([^\\^]*?)\^FS/.exec(block)?.[1]?.replace(/^>/, '') ?? ''
    if (!fd && !/\^G/.test(block)) continue

    if (/\^BQ|\^B0/.test(block)) {
      const mag = parseInt(/\^BQ[^,]*,[^,]*,(\d+)/.exec(block)?.[1] ?? '3', 10)
      const side = Math.max(12, mag * 8)
      objects.push({
        kind: 'barcode',
        value: fd || '{{sku}}',
        symbology: 'qrcode',
        humanReadable: false,
        x,
        y,
        w: dotsToMm(side * 8, dpi),
        h: dotsToMm(side * 8, dpi),
      })
      continue
    }

    if (/\^BX|\^B7/.test(block)) {
      objects.push({
        kind: 'barcode',
        value: fd || '{{sku}}',
        symbology: 'datamatrix',
        humanReadable: false,
        x,
        y,
        w: 20,
        h: 20,
      })
      continue
    }

    if (/\^BC|\^BE|\^B3|\^BA|\^B8/.test(block)) {
      const height = parseInt(/\^B[A-Z0-9]+,(\d+)/.exec(block)?.[1] ?? '60', 10)
      objects.push({
        kind: 'barcode',
        value: fd || '{{sku}}',
        symbology: 'code128',
        humanReadable: true,
        x,
        y,
        w: Math.max(30, size.w * 0.6),
        h: dotsToMm(height, dpi),
      })
      continue
    }

    if (/\^GB/.test(block)) {
      const gb = /\^GB(\d+),(\d+)/.exec(block)
      if (gb) {
        objects.push({
          kind: 'rect',
          value: '',
          x,
          y,
          w: dotsToMm(parseInt(gb[1]!, 10), dpi),
          h: dotsToMm(parseInt(gb[2]!, 10), dpi),
        })
      }
      continue
    }

    if (/\^A/.test(block) && fd) {
      const ah = parseInt(/\^A[^,]+,(\d+)/.exec(block)?.[1] ?? '30', 10)
      objects.push({
        kind: 'text',
        value: fd,
        x,
        y,
        w: Math.max(20, size.w - x - 4),
        h: dotsToMm(ah + 4, dpi),
        fontSize: dotsToMm(ah, dpi) * 0.8,
      })
    }
  }

  if (objects.length === 0) {
    warnings.push('No ^FO objects parsed — file may use unsupported ZPL.')
    objects.push({
      kind: 'text',
      value: 'Imported ZPL — add elements manually',
      name: 'note',
    })
  }

  let doc: LabelDocument = {
    version: 1,
    name: slugImportName(fileName),
    unit: 'mm',
    size,
    stockId: matchStockId(size.w, size.h),
    dpi,
    sampleData: { sku: 'SAMPLE', serial: '000001' },
    elements: layoutImportedObjects(size, objects, dpi),
  }
  doc = fitDocumentLayout(doc)
  warnings.push(
    'Imported from ZPL (printer export). Symbology and fonts are approximate.',
  )
  return { doc, warnings }
}
