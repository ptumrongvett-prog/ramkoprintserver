import type { LabelDocument } from '../../types/label'
import { matchStockId } from '../zebraStocks'
import { fitDocumentLayout } from '../reflowLabel'
import {
  isLikelyBarcodeObject,
  mapBarTenderSymbology,
  slugImportName,
  toRamkoFieldRef,
} from './bartenderMap'
import {
  layoutImportedObjects,
  type ImportedObject,
} from './layoutImported'

export type BtxmlImportResult = {
  doc: LabelDocument
  warnings: string[]
}

function parseXml(text: string): Document {
  const parser = new DOMParser()
  const doc = parser.parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid XML (not a BarTender BTXML response?)')
  }
  return doc
}

function text(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? ''
}

function attr(el: Element, name: string): string {
  return el.getAttribute(name)?.trim() ?? ''
}

/** Find label width/height in mm from GetFormatProperties-style XML. */
function parsePageSizeMm(root: Document): { w: number; h: number } | null {
  const all = root.getElementsByTagName('*')
  let wMm: number | null = null
  let hMm: number | null = null

  for (let i = 0; i < all.length; i++) {
    const el = all[i]!
    const tag = el.tagName.toLowerCase()
    const body = text(el)
    if (/labelwidth|pagewidth|width/i.test(tag) && body) {
      const n = parseDimension(body, el)
      if (n != null) wMm = n
    }
    if (/labelheight|pageheight|height/i.test(tag) && body) {
      const n = parseDimension(body, el)
      if (n != null) hMm = n
    }
  }

  // Seagull often returns triplets: mils, mm, inches in sibling nodes — pick mm-sized values
  if (wMm == null || hMm == null) {
    const nums = extractMmCandidates(root)
    if (nums.length >= 2) {
      const sorted = [...nums].sort((a, b) => b - a)
      wMm = wMm ?? sorted[0]!
      hMm = hMm ?? sorted[1]!
    }
  }

  if (wMm != null && hMm != null && wMm > 5 && hMm > 5) {
    return { w: wMm, h: hMm }
  }
  return null
}

function parseDimension(body: string, el: Element): number | null {
  const unit =
    el.getAttribute('Unit') ??
    el.getAttribute('unit') ??
    el.parentElement?.getAttribute('Unit') ??
    ''
  const n = parseFloat(body.replace(/[^\d.]/g, ''))
  if (!Number.isFinite(n)) return null
  if (/inch|in/i.test(unit) || /inch/i.test(body)) return n * 25.4
  if (/mil/i.test(unit)) return (n / 1000) * 25.4
  if (n > 50 && n < 500) return n
  if (n > 500 && n < 8000) return (n / 1000) * 25.4
  return n
}

function extractMmCandidates(root: Document): number[] {
  const out: number[] = []
  const walk = root.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walk.nextNode())) {
    const t = node.textContent?.trim() ?? ''
    if (!/^\d+(\.\d+)?$/.test(t)) continue
    const v = parseFloat(t)
    if (v >= 12 && v <= 400) out.push(v)
  }
  return out
}

function parseNamedSources(root: Document): ImportedObject[] {
  const objects: ImportedObject[] = []
  const seen = new Set<string>()

  const tags = ['NamedSubString', 'NamedDataSource', 'DataSource', 'SubString']
  for (const tag of tags) {
    for (const el of root.getElementsByTagName(tag)) {
      const name =
        attr(el, 'Name') ||
        attr(el, 'ShareName') ||
        attr(el, 'name') ||
        text(el.querySelector('Name'))
      if (!name || seen.has(name)) continue
      seen.add(name)
      const value =
        text(el) ||
        text(el.querySelector('Value')) ||
        toRamkoFieldRef(name, '')
      const type = attr(el, 'Type').toLowerCase()
      if (isLikelyBarcodeObject(type, '', name)) {
        objects.push({
          kind: 'barcode',
          name,
          value: toRamkoFieldRef(name, value),
          symbology: mapBarTenderSymbology(name),
          humanReadable: true,
        })
      } else {
        objects.push({
          kind: 'text',
          name,
          value: toRamkoFieldRef(name, value || name),
        })
      }
    }
  }
  return objects
}

function parsePrintObjects(root: Document): ImportedObject[] {
  const objects: ImportedObject[] = []
  for (const el of root.getElementsByTagName('Object')) {
    const type = attr(el, 'Type')
    const name = attr(el, 'Name')
    const subType = attr(el, 'SubType')
    const ds =
      attr(el, 'DatasourceValue') ||
      attr(el, 'HumanReadableValue') ||
      ''
    const parts: string[] = []
    for (const sub of el.getElementsByTagName('SubString')) {
      const v = text(sub)
      if (v) parts.push(v)
    }
    const value = ds || parts.join('') || toRamkoFieldRef(name, name)

    if (/picture|image/i.test(type)) {
      objects.push({ kind: 'image', name, value: '' })
    } else if (isLikelyBarcodeObject(type, subType, name)) {
      objects.push({
        kind: 'barcode',
        name,
        value: toRamkoFieldRef(name, value),
        symbology: mapBarTenderSymbology(subType || type),
        humanReadable: Boolean(attr(el, 'HumanReadableValue') || parts.length),
      })
    } else if (/text|date|clock/i.test(type)) {
      objects.push({
        kind: 'text',
        name,
        value: value || name,
      })
    }
  }
  return objects
}

export function importBtxmlXml(text: string, fileName: string): BtxmlImportResult {
  const warnings: string[] = []
  const root = parseXml(text)
  const parsedSize = parsePageSizeMm(root)
  const size = parsedSize ?? { w: 101.6, h: 50.8 }
  if (!parsedSize) {
    warnings.push(
      'Could not read label size from XML — using default 4×2″ (101.6×50.8 mm). Adjust under Label size.',
    )
  }

  let objects = parsePrintObjects(root)
  if (objects.length === 0) objects = parseNamedSources(root)
  if (objects.length === 0) {
    warnings.push(
      'No objects or named data sources found in XML. Export GetFormatProperties or print with ReturnLabelData from BarTender.',
    )
    objects.push({
      kind: 'text',
      name: 'Imported',
      value: 'Edit me — re-export BTXML with object data',
    })
  }

  const sampleData: Record<string, string> = {}
  for (const o of objects) {
    const m = o.value.match(/^\{\{(\w+)\}\}$/)
    if (m) sampleData[m[1]!] = o.name ?? m[1]!
  }

  const dpi = 203
  let doc: LabelDocument = {
    version: 1,
    name: slugImportName(fileName),
    unit: 'mm',
    size,
    stockId: matchStockId(size.w, size.h),
    dpi,
    sampleData,
    elements: layoutImportedObjects(size, objects, dpi),
  }
  doc = fitDocumentLayout(doc)
  warnings.push(
    'Imported from BarTender XML (BTXML response). Verify positions, fonts, and symbologies in the designer.',
  )
  return { doc, warnings }
}

export function importRamkoJson(text: string): BtxmlImportResult {
  const parsed = JSON.parse(text) as LabelDocument
  if (parsed.version !== 1 || !parsed.elements || !parsed.size) {
    throw new Error('Not a Ramko Track v1 template (.ramko.json)')
  }
  // Never reflow a saved .ramko.json — fitDocumentLayout was shifting x/y and
  // shrinking fonts on every FS01 sync / reopen. Positions are authorial.
  return {
    doc: parsed,
    warnings: [],
  }
}
