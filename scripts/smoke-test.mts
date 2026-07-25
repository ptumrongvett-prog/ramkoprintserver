/**
 * Headless smoke tests (no browser, no printer). Run: npm run smoke
 */
import { applyStockSize, rotateLabelOrientation } from '../src/lib/applyStock.ts'
import { createDefaultDocument } from '../src/lib/defaults.ts'
import {
  formatSizeInches,
  guessSizeFromPath,
  importLabelFromText,
  parseTemplateSize,
  peekBtwLabelSize,
  peekPackEntrySize,
  resolveBtwLabelSize,
} from '../src/lib/import/index.ts'
import { runPreflight } from '../src/lib/preflight.ts'
import { reflowDocumentSize } from '../src/lib/reflowLabel.ts'
import { buildPrintPayload } from '../src/lib/printDispatch.ts'
import {
  buildBlankCustomSize,
  LABEL_TEMPLATES,
} from '../src/lib/templates.ts'
import { driverPageForPrinter } from '../src/lib/driverLinks.ts'
import { ZEBRA_MODEL_DRIVER_PAGES, ZEBRA_SOFTWARE_LINKS } from '../src/lib/zebraSetup.ts'
import { parseCsv } from '../src/lib/csv.ts'
import { collectLayoutValidationErrors } from '../src/lib/validateLayout.ts'
import {
  geometryAfterScale,
  TEXT_BOX_PAD_MM,
  textGlyphBox,
} from '../src/lib/elementGeometry.ts'
import { measureTextBox } from '../src/lib/textMetrics.ts'
import { renderThumbSvg, thumbDataUri } from '../src/lib/renderThumb.ts'
import {
  MIN_CROP_MM,
  normRectToSourcePixels,
  photoCropRect,
} from '../src/lib/cropImage.ts'
import {
  DEFAULT_LABEL_FONT_FAMILY,
  FONT_FAMILIES,
  FONT_FAMILY_GROUPS,
  FONT_FAMILY_LABELS,
  isCatalogFontFamily,
  labelForFontFamily,
} from '../src/lib/barcodeCatalog.ts'
import { normalizeFontFamily } from '../src/lib/textMetrics.ts'
import type {
  BarcodeElement,
  LabelElement,
  LineElement,
  RectElement,
  TextElement,
} from '../src/types/label.ts'

let passed = 0
let failed = 0

function ok(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    console.error(`  ✗ ${name}${detail ? `: ${detail}` : ''}`)
  }
}

async function assertRejects(name: string, fn: () => Promise<unknown>) {
  try {
    await fn()
    failed++
    console.error(`  ✗ ${name}: expected a rejection`)
  } catch {
    passed++
    console.log(`  ✓ ${name}`)
  }
}

function assert(name: string, fn: () => void) {
  try {
    fn()
    passed++
    console.log(`  ✓ ${name}`)
  } catch (e) {
    failed++
    console.error(`  ✗ ${name}:`, e instanceof Error ? e.message : e)
  }
}

console.log('Smoke: layout validation')
ok('layout matrix', collectLayoutValidationErrors().length === 0)

console.log('\nSmoke: label font catalog')
{
  ok(
    'default font is in FONT_FAMILIES',
    (FONT_FAMILIES as readonly string[]).includes(DEFAULT_LABEL_FONT_FAMILY),
  )
  ok('font catalog has at least 25 options', FONT_FAMILIES.length >= 25)
  ok(
    'every font has a label',
    FONT_FAMILIES.every((f) => Boolean(FONT_FAMILY_LABELS[f])),
  )
  const grouped = new Set(FONT_FAMILY_GROUPS.flatMap((g) => g.fonts))
  ok(
    'font groups cover the full catalog',
    FONT_FAMILIES.every((f) => grouped.has(f)) &&
      grouped.size === FONT_FAMILIES.length,
  )
  ok(
    'no duplicate family stacks',
    new Set(FONT_FAMILIES).size === FONT_FAMILIES.length,
  )
  // Two rows reading "Menlo" would look like a rendering bug in the picker.
  const names = FONT_FAMILIES.map((f) => FONT_FAMILY_LABELS[f])
  ok('no duplicate display names', new Set(names).size === names.length)
  ok(
    'group headers are Sans / Serif / Mono / Display',
    FONT_FAMILY_GROUPS.map((g) => g.label).join(',') ===
      'Sans,Serif,Mono,Display',
  )
  // The picker previews each row with the same string Konva measures with.
  ok(
    'every family survives quoting for canvas + preview',
    FONT_FAMILIES.every((f) => {
      const q = normalizeFontFamily(f)
      return q.split(',').length === f.split(',').length && q.includes(',')
    }),
  )
  ok(
    'catalog membership check agrees with the flat list',
    FONT_FAMILIES.every((f) => isCatalogFontFamily(f)) &&
      !isCatalogFontFamily('Wingdings, fantasy'),
  )
  // Bartender imports carry families we do not ship; the picker still names them.
  ok(
    'imported families fall back to their primary name',
    labelForFontFamily('"Zurich BT", Arial, sans-serif') === 'Zurich BT' &&
      labelForFontFamily(DEFAULT_LABEL_FONT_FAMILY) === 'Inter (default)',
  )
  const blank = createDefaultDocument()
  const textEl = blank.elements.find((e) => e.type === 'text') as
    | TextElement
    | undefined
  ok(
    'new docs still default to Inter stack',
    textEl?.fontFamily === DEFAULT_LABEL_FONT_FAMILY,
  )
}

console.log('\nSmoke: Bartender size resolution')
{
  const fromPath = guessSizeFromPath('Bartender1/1x0.5/INPUTWORDS_1x0.5.btw')
  ok(
    'path 1x0.5 → 25.4×12.7 mm',
    !!fromPath &&
      Math.abs(fromPath.w - 25.4) < 0.05 &&
      Math.abs(fromPath.h - 12.7) < 0.05,
  )
  const fromPath4x6 = guessSizeFromPath('Bartender1/4x6/label.btw')
  ok(
    'path 4x6 → 101.6×152.4 mm',
    !!fromPath4x6 &&
      Math.abs(fromPath4x6.w - 101.6) < 0.05 &&
      Math.abs(fromPath4x6.h - 152.4) < 0.05,
  )
  const ts = parseTemplateSize('<Metadata><TemplateSize>1" x 0.5"</TemplateSize></Metadata>')
  ok(
    'TemplateSize 1×0.5',
    !!ts && Math.abs(ts.w - 25.4) < 0.05 && Math.abs(ts.h - 12.7) < 0.05,
  )
  const ts098 = parseTemplateSize('<TemplateSize>0.98" x 0.5"</TemplateSize>')
  ok(
    'TemplateSize 0.98×0.5',
    !!ts098 && Math.abs(ts098.w - 0.98 * 25.4) < 0.05,
  )
  const preferTemplate = resolveBtwLabelSize('Bartender1/2x1/Fastport.btw', [
    '<TemplateSize>1.8" x 1"</TemplateSize>',
  ])
  ok(
    'TemplateSize beats path',
    preferTemplate.source === 'template-size' &&
      Math.abs(preferTemplate.w - 1.8 * 25.4) < 0.05,
  )
  const preferPath = resolveBtwLabelSize('Bartender1/4x2/ATTENTION.btw', [
    'no size here',
  ])
  ok(
    'path used when no TemplateSize',
    preferPath.source === 'path' && Math.abs(preferPath.w - 101.6) < 0.05,
  )
  ok('formatSizeInches', formatSizeInches(25.4, 12.7) === '1×0.5″')
}

console.log('\nSmoke: pack entry size peek (zip contents)')
{
  const fakeBtw = new TextEncoder().encode(
    'Seagull.BarTender <Metadata><TemplateSize>1.8" x 1"</TemplateSize></Metadata>',
  )
  const peeked = peekBtwLabelSize(
    fakeBtw,
    'Bartender1/2x1/Fastport2x1.btw',
  )
  ok(
    'peek TemplateSize beats folder 2x1',
    peeked.source === 'template-size' &&
      Math.abs(peeked.w - 1.8 * 25.4) < 0.05 &&
      Math.abs(peeked.h - 25.4) < 0.05,
  )
  const peekedPack = peekPackEntrySize(
    fakeBtw,
    'Fastport2x1.btw',
    'Bartender1/2x1/Fastport2x1.btw',
  )
  ok(
    'peekPackEntrySize exposes content mm',
    Math.abs(peekedPack.w - peeked.w) < 0.01 &&
      Math.abs(peekedPack.h - peeked.h) < 0.01,
  )
}

console.log('\nSmoke: reflow / stock')
const base = createDefaultDocument()
const on6x4 = applyStockSize(base, '4x6')
assert('4×6 reflow fits', () => {
  for (const el of on6x4.elements) {
    if (el.x + el.w > on6x4.size.w + 0.6) throw new Error(`overflow x ${el.id}`)
    if (el.y + el.h > on6x4.size.h + 0.6) throw new Error(`overflow y ${el.id}`)
  }
})
const swapped = rotateLabelOrientation(on6x4)
ok('swap W↔H keeps positive size', swapped.size.w > 0 && swapped.size.h > 0)
const custom = reflowDocumentSize(base, { w: 50, h: 25 })
ok('custom shrink reflow', custom.size.w === 50 && custom.size.h === 25)

console.log('\nSmoke: ZPL import')
const sampleZpl = `^XA
^MD30
^PW812
^LL406
^FO50,50^BQN,2,4^FDQA,TEST-SKU^FS
^FO50,200^A0N,30,30^FDHello Ramko^FS
^XZ`
const zplImp = importLabelFromText(sampleZpl, 'test.zpl')
ok('ZPL import doc', zplImp.doc.elements.length >= 1)
ok('ZPL import name', zplImp.doc.name.length > 0)

console.log('\nSmoke: Ramko JSON round-trip')
const json = JSON.stringify(createDefaultDocument())
const jsonImp = importLabelFromText(json, 'x.ramko.json')
ok('JSON import version', jsonImp.doc.version === 1)
ok('JSON element count', jsonImp.doc.elements.length === base.elements.length)

console.log('\nSmoke: selection box + resize geometry')
{
  const wideText: TextElement = {
    id: 'el_lot',
    type: 'text',
    x: 10,
    y: 8,
    // The reported bug: a full-label-width box around one short line.
    w: 90,
    h: 6,
    value: 'LOT: LOT-2026-07  SN: 000001',
    fontSize: 4,
    fontFamily: 'Arial',
  }

  const box = textGlyphBox(wideText, wideText.value)
  ok('short line gets a tight frame', box.tight)
  ok(
    'frame hugs the glyphs, not the stored width',
    box.frameW > 0 && box.frameW < wideText.w * 0.75,
    `frame ${box.frameW.toFixed(1)}mm of ${wideText.w}mm`,
  )
  ok(
    'frame is the glyph rect plus padding',
    Math.abs(box.frameW - (box.glyphW + TEXT_BOX_PAD_MM * 2)) < 1e-6 &&
      Math.abs(box.frameX - (box.glyphX - TEXT_BOX_PAD_MM)) < 1e-6,
  )
  // The pad must never move the text, or the preview stops matching print.
  ok('padding does not shift the glyphs', box.glyphX === 0 && box.glyphY === 0)

  const grown = geometryAfterScale(wideText, wideText.value, {
    x: 10,
    y: 8,
    scaleX: 2,
    scaleY: 2,
    rotation: 0,
  }) as Partial<TextElement>
  ok(
    'corner drag doubles the font',
    Math.abs((grown.fontSize ?? 0) - 8) < 1e-6,
    `got ${grown.fontSize}`,
  )
  ok(
    'corner drag doubles the stored box',
    Math.abs((grown.w ?? 0) - box.glyphW * 2) < 1e-6,
  )

  // Konva scale is a float; Size (mm) must land on the same 0.1mm grid the
  // Inspector uses, not raw IEEE noise like 3.953081460372363.
  const messyScale = 0.9882703650930908
  const messy = geometryAfterScale(wideText, wideText.value, {
    x: 10,
    y: 8,
    scaleX: messyScale,
    scaleY: messyScale,
    rotation: 0,
  }) as Partial<TextElement>
  ok(
    'scaled fontSize rounds to 1 decimal mm',
    messy.fontSize === 4,
    `got ${messy.fontSize}`,
  )

  // Side-edge (free axis): widen must not change the font — only corners /
  // vertical scale bake a new fontSize.
  const widened = geometryAfterScale(wideText, wideText.value, {
    x: 10,
    y: 8,
    scaleX: 1.5,
    scaleY: 1,
    rotation: 0,
  }) as Partial<TextElement>
  ok(
    'horizontal side drag keeps fontSize',
    widened.fontSize === 4,
    `got ${widened.fontSize}`,
  )
  ok(
    'horizontal side drag widens the stored box',
    Math.abs((widened.w ?? 0) - box.glyphW * 1.5) < 1e-6,
  )
  ok(
    'resized text drops the dead width instead of scaling it',
    (grown.w ?? 0) < wideText.w * 2,
    `${(grown.w ?? 0).toFixed(1)}mm vs ${wideText.w * 2}mm`,
  )
  // Re-measuring the committed element must land on the same frame, or the
  // box would creep every time the user grabs a handle.
  const settled = textGlyphBox(
    { ...wideText, ...grown } as TextElement,
    wideText.value,
  )
  ok('resize is stable when re-measured', settled.tight && settled.glyphX === 0)
  ok(
    'committed width matches the re-measured glyphs',
    Math.abs(settled.glyphW - (grown.w ?? 0)) < 0.5,
    `${settled.glyphW.toFixed(1)} vs ${(grown.w ?? 0).toFixed(1)}`,
  )

  // Auto-fit keeps its layout box: the box drives the font, not the reverse.
  const fitted: TextElement = { ...wideText, id: 'el_fit', autoFit: true }
  const fittedBox = textGlyphBox(fitted, fitted.value)
  ok(
    'auto-fit keeps its stored box',
    !fittedBox.tight && fittedBox.frameW === 90,
  )
  const fittedGrown = geometryAfterScale(fitted, fitted.value, {
    x: 10,
    y: 8,
    scaleX: 0.5,
    scaleY: 0.5,
    rotation: 0,
  }) as Partial<TextElement>
  ok('auto-fit resizes the box only', fittedGrown.fontSize === undefined)
  ok('auto-fit box halves', Math.abs((fittedGrown.w ?? 0) - 45) < 1e-6)

  // Every other type has to survive the same batched path.
  const rect: RectElement = {
    id: 'el_box',
    type: 'rect',
    x: 4,
    y: 4,
    w: 20,
    h: 10,
  }
  const rectGrown = geometryAfterScale(rect, '', {
    x: 8,
    y: 6,
    scaleX: 1.5,
    scaleY: 3,
    rotation: 0,
  })
  ok(
    'rect scales both axes and moves',
    rectGrown.w === 30 && rectGrown.h === 30 && rectGrown.x === 8,
  )

  const rule: LineElement = {
    id: 'el_rule',
    type: 'line',
    x: 2,
    y: 20,
    w: 40,
    h: 0.4,
  }
  const ruleGrown = geometryAfterScale(rule, '', {
    x: 2,
    y: 20,
    scaleX: 0.25,
    scaleY: 5,
    rotation: 0,
  })
  ok(
    'line scales length only',
    ruleGrown.w === 10 && ruleGrown.h === undefined,
  )

  const square: BarcodeElement = {
    id: 'el_dm',
    type: 'barcode',
    x: 0,
    y: 0,
    w: 12,
    h: 12,
    value: '123',
    symbology: 'datamatrix',
  }
  const squareGrown = geometryAfterScale(square, '', {
    x: 0,
    y: 0,
    scaleX: 2,
    scaleY: 1,
    rotation: 0,
  })
  ok(
    'square symbology stays square',
    squareGrown.w === squareGrown.h && squareGrown.w === 24,
  )
}

console.log('\nSmoke: text renders every character')
{
  /**
   * Konva Text._setTextData, transcribed. A fixed `width` is a hard limit:
   * the overflow is cut and discarded, with no ellipsis unless asked for and
   * no warning either way. Reproducing it here is the only way to prove
   * headlessly that a config cannot swallow a glyph.
   */
  function konvaPaints(
    text: string,
    cfg: {
      width?: number
      height?: number
      wrap: 'none' | 'word' | 'char'
      fontSize: number
      measure: (s: string) => number
    },
  ): string[] {
    const painted: string[] = []
    const lineH = cfg.fontSize
    const fixedWidth = cfg.width !== undefined
    const fixedHeight = cfg.height !== undefined
    const maxWidth = cfg.width ?? 0
    const maxHeight = cfg.height ?? 0
    const shouldWrap = cfg.wrap !== 'none'
    const wrapAtWord = cfg.wrap !== 'char' && shouldWrap
    let usedHeight = 0

    for (const paragraph of text.split('\n')) {
      let line = paragraph
      if (fixedWidth && cfg.measure(line) > maxWidth) {
        while (line.length > 0) {
          let low = 0
          let high = line.length
          let match = ''
          let matchWidth = 0
          while (low < high) {
            const mid = (low + high) >>> 1
            const substr = line.slice(0, mid + 1)
            const substrWidth = cfg.measure(substr)
            if (substrWidth <= maxWidth) {
              low = mid + 1
              match = substr
              matchWidth = substrWidth
            } else {
              high = mid
            }
          }
          // Not even one glyph fits — Konva abandons the whole line.
          if (!match) break
          if (wrapAtWord) {
            const nextChar = line[match.length]
            const wrapIndex =
              (nextChar === ' ' || nextChar === '-') && matchWidth <= maxWidth
                ? match.length
                : Math.max(match.lastIndexOf(' '), match.lastIndexOf('-')) + 1
            if (wrapIndex > 0) {
              low = wrapIndex
              match = line.slice(0, low)
            }
          }
          painted.push(match.trimEnd())
          usedHeight += lineH
          // The guillotine: wrap 'none' stops here and the rest is gone.
          if (!shouldWrap || (fixedHeight && usedHeight + lineH > maxHeight)) {
            break
          }
          line = line.slice(low).trimStart()
          if (line.length > 0 && cfg.measure(line) <= maxWidth) {
            painted.push(line)
            usedHeight += lineH
            break
          }
        }
      } else {
        painted.push(line)
        usedHeight += lineH
      }
      if (fixedHeight && usedHeight + lineH > maxHeight) break
    }
    return painted
  }

  const glyphs = (s: string) => s.replace(/\s+/g, '')

  const sample: TextElement = {
    id: 'el_input',
    type: 'text',
    x: 3,
    y: 3,
    w: 19.4,
    h: 8,
    value: 'imput',
    fontSize: 3.5,
    fontFamily: 'Arial',
  }

  // Glyph advances round per glyph, so Konva measuring at 14px lands a few
  // percent wider than anything derived from a larger reference size. Chrome
  // put "imput" at 36.7px against our 33.4px — this is that gap, in mm.
  const konvaIsWiderBy = 1.1
  const painted = (el: TextElement, display = el.value) => {
    const box = textGlyphBox(el, display)
    return konvaPaints(display, {
      width: box.textW,
      height: box.textH,
      wrap: box.tight ? 'none' : 'word',
      fontSize: box.fontSize,
      measure: (s) =>
        measureTextBox(s, box.fontSize, { fontFamily: el.fontFamily }).w *
        konvaIsWiderBy,
    })
  }

  ok(
    'short line keeps its last character',
    painted(sample).join('') === 'imput',
    `painted "${painted(sample).join('')}"`,
  )
  ok(
    'all-caps run keeps its last character',
    painted({ ...sample, value: 'INPUT' }).join('') === 'INPUT',
  )
  ok(
    'the reported WORDS case survives',
    painted({ ...sample, value: 'WORDS' }).join('') === 'WORDS',
  )

  // The regression itself: the old config handed Konva our own measurement
  // as a fixed width, and any disagreement ate the trailing glyph.
  const legacy = konvaPaints('imput', {
    width: measureTextBox('imput', 3.5, { fontFamily: 'Arial' }).w,
    wrap: 'none',
    fontSize: 3.5,
    measure: (s) =>
      measureTextBox(s, 3.5, { fontFamily: 'Arial' }).w * konvaIsWiderBy,
  })
  ok(
    'the old fixed width did drop it (guard for this test)',
    legacy.join('') === 'impu',
    `legacy painted "${legacy.join('')}"`,
  )

  // Too narrow to hug: the run wraps, but nothing may be deleted.
  const cramped: TextElement = { ...sample, w: 6, h: 4, value: 'INPUTWORDS' }
  ok(
    'a box far too narrow wraps instead of truncating',
    glyphs(painted(cramped).join('')) === 'INPUTWORDS',
    `painted "${painted(cramped).join('|')}"`,
  )
  ok(
    'a cramped box needs more than one line',
    painted(cramped).length > 1,
  )

  // Auto-fit shrinks to the box, and still may not lose anything.
  const fits: TextElement = {
    ...sample,
    w: 12,
    h: 5,
    value: 'INPUTWORDS',
    autoFit: true,
  }
  const fitBox = textGlyphBox(fits, fits.value)
  ok('auto-fit shrinks below the preferred size', fitBox.fontSize < 3.5)
  ok(
    'auto-fit keeps every character',
    glyphs(painted(fits).join('')) === 'INPUTWORDS',
  )

  // A fixed height is the other silent eraser: it deletes whole lines.
  ok(
    'no text node is given a clipping height',
    textGlyphBox(sample, sample.value).textH === undefined &&
      fitBox.textH === undefined &&
      textGlyphBox(cramped, cramped.value).textH === undefined,
  )
  ok(
    'a hugged run is given no width to be cut against',
    textGlyphBox(sample, sample.value).textW === undefined,
  )

  // Multi-line values must survive intact, wrapped or not.
  const stacked: TextElement = {
    ...sample,
    w: 19.4,
    h: 4,
    value: 'LOT-9\nSN-000001',
  }
  ok(
    'both hard lines are painted',
    glyphs(painted(stacked).join('')) === glyphs('LOT-9\nSN-000001'),
    `painted "${painted(stacked).join('|')}"`,
  )
}

console.log('\nSmoke: print payload generation')
;(async () => {
  const row = base.sampleData
  const zpl = await buildPrintPayload(base, [row], 'zpl')
  ok('ZPL has ^XA/^XZ', zpl.includes('^XA') && zpl.includes('^XZ'))
  const tspl = await buildPrintPayload(base, [row], 'tspl')
  ok('TSPL non-empty', tspl.trim().length > 10)
  ok('TSPL not ZPL', !tspl.includes('^XA'))

  console.log('\nSmoke: preflight')
  const issues = runPreflight(base, row)
  ok('preflight runs', Array.isArray(issues))

  console.log('\nSmoke: CSV batch sample')
  const csv = `product_name,sku,lot\nWidget,W-1,L-1\n`
  const { rows } = parseCsv(csv)
  ok('CSV rows', rows.length === 1 && rows[0]?.sku === 'W-1')

  console.log('\nSmoke: all templates build')
  for (const t of LABEL_TEMPLATES) {
    const doc = t.build()
    ok(`template ${t.id}`, doc.elements.length >= 1 && doc.size.w > 0)
  }

  console.log('\nSmoke: template × stock spot check (shipping 4×6 on 4×2)')
  const ship = LABEL_TEMPLATES.find((t) => t.id === 'shipping-4x6')
  if (ship) {
    const d = applyStockSize(ship.build(), '4x2')
    ok('shipping on 4×2 no crash', d.size.w > 0)
  }

  console.log('\nSmoke: custom-size blank template')
  const customDoc = buildBlankCustomSize(76.2, 25.4, 'Custom 3×1')
  ok('custom size mm', customDoc.size.w === 76.2 && customDoc.size.h === 25.4)
  ok('custom stockId', customDoc.stockId === 'custom')
  ok('custom has border', customDoc.elements.some((e) => e.type === 'rect'))

  console.log('\nSmoke: durable serial allocator')
  const {
    allocatePrintSerials,
    buildRowData,
    formatSerialValue,
    peekDocNextSerial,
    setDocNextSerial,
  } = await import('../src/lib/serial.ts')
  const {
    clearSerialCounters,
    SERIAL_COUNTERS_STORAGE_KEY,
  } = await import('../src/lib/serialCounters.ts')
  clearSerialCounters()
  const serialDoc = {
    ...base,
    name: 'Smoke Serial Label',
    serial: {
      field: 'serial',
      kind: 'numeric' as const,
      start: 100,
      step: 1,
      pad: 6,
      prefix: 'SN',
    },
  }
  ok(
    'format pad+prefix',
    formatSerialValue(serialDoc.serial, 100) === 'SN000100',
  )
  ok('peek starts at seed', peekDocNextSerial(serialDoc) === 100)
  const batch1 = allocatePrintSerials(serialDoc, [
    { sku: 'A' },
    { sku: 'B' },
    { sku: 'C' },
  ])
  ok(
    'allocate 3 consecutive',
    batch1.values.join(',') === '100,101,102' &&
      batch1.rows[0]?.serial === 'SN000100' &&
      batch1.rows[2]?.serial === 'SN000102',
  )
  ok('next after batch is 103', batch1.nextAfter === 103)
  ok('peek after allocate', peekDocNextSerial(serialDoc) === 103)
  const preview = buildRowData(serialDoc, undefined, 0)
  ok('preview uses durable next', preview.serial === 'SN000103')
  const synced = setDocNextSerial(serialDoc, 500)
  ok('set next seed', synced?.start === 500 && peekDocNextSerial(serialDoc) === 500)
  const batch2 = allocatePrintSerials(
    { ...serialDoc, serial: synced! },
    [{ sku: 'D' }],
  )
  ok('continue after seed', batch2.values[0] === 500 && batch2.nextAfter === 501)
  ok(
    'storage key constant',
    SERIAL_COUNTERS_STORAGE_KEY === 'ramko-track-serial-counters-v1',
  )

  console.log('\nSmoke: no master URL → local-first still works (solo/dev)')
  const { allocateJobSerials, allocatePrintSerials: allocLocal } = await import(
    '../src/lib/serial.ts'
  )
  const {
    isCentralSerialMode,
    isMasterBound,
    isRelayPrintEnabled,
    saveRelayConfig,
    loadRelayConfig,
  } = await import('../src/lib/relay.ts')
  const priorRelay = loadRelayConfig()
  saveRelayConfig({
    ...priorRelay,
    url: '',
    centralSerials: false,
    masterLocked: false,
  })
  ok('master unbound by default (cleared)', isMasterBound() === false)
  ok('central mode off when unbound', isCentralSerialMode() === false)
  ok('relay print off when unbound', isRelayPrintEnabled() === false)
  const offline = await allocateJobSerials({ ...serialDoc, serial: synced! }, [
    { sku: 'E' },
  ])
  ok(
    'uses local counter when unbound',
    offline.source === 'local' && offline.values[0] === 501,
  )

  console.log(
    '\nSmoke: Controlled → cloud serials (no Mac); Shared stays local',
  )
  const { usesControlledSerials } = await import('../src/lib/relay.ts')
  const { allocateCloudSerials } = await import('../src/lib/cloudSerials.ts')
  saveRelayConfig({
    ...loadRelayConfig(),
    url: '',
    centralSerials: false,
    masterLocked: false,
  })
  const unboundCfg = loadRelayConfig()
  ok('master unbound still OK for Controlled cloud', isMasterBound(unboundCfg) === false)
  ok(
    'Shared (not controlled) does not use cloud serials',
    usesControlledSerials(false, unboundCfg) === false,
  )
  ok(
    'Controlled uses cloud serials without Mac URL',
    usesControlledSerials(true, unboundCfg) === true,
  )
  let sharedLocalOk = false
  try {
    const sharedAlloc = allocLocal(
      { ...serialDoc, serial: synced! },
      [{ sku: 'X' }],
      unboundCfg,
      { controlled: false },
    )
    sharedLocalOk =
      sharedAlloc.source === 'local' && sharedAlloc.values.length === 1
  } catch {
    sharedLocalOk = false
  }
  ok('Shared local allocate OK without master', sharedLocalOk)

  let localForbidden = false
  try {
    allocLocal(
      { ...serialDoc, serial: synced! },
      [{ sku: 'X' }],
      unboundCfg,
      { controlled: true },
    )
  } catch (e) {
    localForbidden =
      e instanceof Error && /local serial allocation is forbidden/i.test(e.message)
  }
  ok('Controlled local allocate throws (cloud only)', localForbidden)

  // Live cloud allocate + uniqueness under concurrency
  const cloudId = `smoke-cloud-${Date.now()}`
  let cloudOk = false
  let cloudDetail = ''
  try {
    const a = await allocateCloudSerials({
      counterId: cloudId,
      count: 3,
      step: 1,
      start: 100,
      by: 'smoke-a',
    })
    const b = await allocateCloudSerials({
      counterId: cloudId,
      count: 2,
      step: 1,
      start: 100,
      by: 'smoke-b',
    })
    const all = [...a.values, ...b.values]
    const unique = new Set(all)
    cloudOk =
      a.source === 'cloud' &&
      b.source === 'cloud' &&
      a.values[0] === 100 &&
      all.length === 5 &&
      unique.size === 5 &&
      b.values[0] === a.next
    cloudDetail = `a=${a.values.join(',')} next=${a.next} b=${b.values.join(',')}`
  } catch (e) {
    cloudDetail = e instanceof Error ? e.message : String(e)
  }
  ok('Cloud allocate never overlaps', cloudOk, cloudDetail)

  let jobCloudOk = false
  let jobCloudDetail = ''
  try {
    const job = await allocateJobSerials(
      {
        ...serialDoc,
        name: `smoke-job-${Date.now()}`,
        serial: { field: 'serial', kind: 'numeric', start: 1, step: 1, pad: 6 },
      },
      [{ sku: 'F' }, { sku: 'G' }],
      { controlled: true },
    )
    jobCloudOk = job.source === 'cloud' && job.values.length === 2
    jobCloudDetail = `${job.source} ${job.values.join(',')}`
  } catch (e) {
    jobCloudDetail = e instanceof Error ? e.message : String(e)
  }
  ok('Controlled job allocate uses cloud (no Mac)', jobCloudOk, jobCloudDetail)

  let sharedJobOk = false
  try {
    const sharedJob = await allocateJobSerials(
      { ...serialDoc, serial: synced! },
      [{ sku: 'G' }],
      { controlled: false },
    )
    sharedJobOk = sharedJob.source === 'local'
  } catch {
    sharedJobOk = false
  }
  ok('Shared job allocate stays local', sharedJobOk)
  // Restore unbound for any later checks
  saveRelayConfig({
    ...priorRelay,
    url: '',
    centralSerials: false,
    masterLocked: false,
  })
  clearSerialCounters()

  console.log('\nSmoke: Zebra link inventory (shape)')
  ok(
    'software links present',
    ZEBRA_SOFTWARE_LINKS.length >= 5 &&
      ZEBRA_SOFTWARE_LINKS.every((l) => l.href.startsWith('https://')),
  )
  ok(
    'model pages present',
    ZEBRA_MODEL_DRIVER_PAGES.length >= 10 &&
      ZEBRA_MODEL_DRIVER_PAGES.every((m) => m.href.includes('zebra.com')),
  )
  ok(
    'no known-dead slugs',
    !ZEBRA_MODEL_DRIVER_PAGES.some(
      (m) =>
        m.href.endsWith('/zd620.html') || m.href.endsWith('/zq620.html'),
    ),
  )

  console.log('\nSmoke: driver page resolver')
  const zt = driverPageForPrinter({ brand: 'Zebra', model: 'ZT411' })
  ok('ZT411 resolves', zt.href.includes('zt411'))
  const zd = driverPageForPrinter({ brand: 'Zebra', model: 'ZD620' })
  ok('ZD620 resolves', zd.href.includes('zd620'))
  const tsc = driverPageForPrinter({ brand: 'TSC', model: 'TE210' })
  ok('TSC hub resolves', tsc.href.includes('tscprinters'))

  console.log('\nSmoke: new elements + forms + autofit')
  const { createElement } = await import('../src/lib/defaults.ts')
  const { autoFitFontSize } = await import('../src/lib/textAutoFit.ts')
  const { validateFormValues, defaultPrintForm } = await import(
    '../src/lib/printForms.ts'
  )
  const table = createElement('table', { w: 100, h: 50 })
  const rfid = createElement('rfid', { w: 100, h: 50 })
  ok('table element', table.type === 'table')
  ok('rfid element', rfid.type === 'rfid')
  ok(
    'autofit shrinks',
    autoFitFontSize({
      text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
      maxW: 20,
      maxH: 8,
      preferred: 8,
    }) < 8,
  )
  ok(
    'form required',
    validateFormValues(defaultPrintForm().map((f) => ({ ...f, required: true })), {
      lot: '',
      qty: '',
    }) !== null,
  )
  const zplTbl = await buildPrintPayload(
    {
      ...base,
      elements: [table],
    },
    [base.sampleData],
    'zpl',
  )
  ok('table emits ZPL', zplTbl.includes('^GB') && zplTbl.includes('^FD'))

  console.log('\nSmoke: multi-select inspector edits')
  {
    const {
      buildSelectionPatches,
      describeSelection,
      selectionForProp,
      sharedValue,
      supportsProp,
    } = await import('../src/lib/multiEdit.ts')

    const t1: TextElement = {
      id: 't1',
      type: 'text',
      x: 2,
      y: 2,
      w: 20,
      h: 8,
      value: 'INPUT',
      fontSize: 4,
      fontFamily: 'Helvetica, Arial, sans-serif',
      bold: true,
    }
    const t2: TextElement = {
      ...t1,
      id: 't2',
      y: 12,
      value: 'WORDS',
      fontSize: 6,
      bold: false,
    }
    const bc: BarcodeElement = {
      id: 'b1',
      type: 'barcode',
      x: 2,
      y: 24,
      w: 30,
      h: 12,
      value: '012345678905',
      symbology: 'upca',
    }

    const bolded = buildSelectionPatches([t1, t2], { bold: true }, t1)
    ok(
      'bold broadcasts to every selected text',
      bolded.length === 2 &&
        bolded.every((p) => (p.patch as TextElement).bold === true),
      JSON.stringify(bolded),
    )

    const retyped = buildSelectionPatches([t1, t2], { value: 'FOO' }, t1)
    ok(
      'text content broadcasts to every selected text',
      retyped.length === 2 &&
        retyped.every((p) => (p.patch as TextElement).value === 'FOO'),
      JSON.stringify(retyped),
    )

    const mixedKinds = buildSelectionPatches([t1, bc], { value: 'FOO' }, t1)
    ok(
      'text value never leaks into a selected barcode',
      mixedKinds.length === 1 && mixedKinds[0]?.id === 't1',
      JSON.stringify(mixedKinds),
    )

    const fontAcross = buildSelectionPatches(
      [t1, bc],
      { fontFamily: 'Georgia, serif' },
      t1,
    )
    ok(
      'font only patches elements that have a font',
      fontAcross.length === 1 && fontAcross[0]?.id === 't1',
      JSON.stringify(fontAcross),
    )

    const geoAll = buildSelectionPatches([t1, t2, bc], { x: 5 }, t1)
    ok(
      'geometry patches every selected kind',
      geoAll.length === 3 && geoAll.every((p) => (p.patch as TextElement).x === 5),
      JSON.stringify(geoAll),
    )

    ok(
      'unknown props are dropped, not written blindly',
      buildSelectionPatches([t1], { nope: 1 } as never, t1).length === 0,
    )
    ok('empty patch is a no-op', buildSelectionPatches([t1, t2], {}, t1).length === 0)
    ok('empty selection is a no-op', buildSelectionPatches([], { bold: true }).length === 0)

    ok(
      'shared value reports mixed bold',
      sharedValue<boolean>([t1, t2], 'bold', t1, Boolean).mixed,
    )
    ok(
      'shared value agrees on a common font',
      sharedValue<string>([t1, t2], 'fontFamily', t1).mixed === false &&
        sharedValue<string>([t1, t2], 'fontFamily', t1).value ===
          'Helvetica, Arial, sans-serif',
    )
    ok(
      'shared value reports mixed size',
      sharedValue<number>([t1, t2], 'fontSize', t1, Number).mixed,
    )
    ok(
      'single selection is never mixed',
      sharedValue<boolean>([t1], 'bold', t1, Boolean).mixed === false,
    )

    ok(
      'bold control speaks for the text objects only',
      selectionForProp([t1, t2, bc], 'bold', t1).length === 2,
    )
    ok('supportsProp knows kinds', supportsProp('text', 'bold') && !supportsProp('barcode', 'bold'))
    ok(
      'selection summary reads plainly',
      describeSelection([t1, t2]) === '2 Text objects' &&
        describeSelection([t1, bc]).startsWith('2 objects ('),
      describeSelection([t1, bc]),
    )
  }

  console.log('\nSmoke: BarTender zip → Ramko templates')
  const store = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, String(v))
    },
    removeItem: (k) => {
      store.delete(k)
    },
    clear: () => store.clear(),
    key: () => null,
    get length() {
      return store.size
    },
  } as Storage

  console.log('\nSmoke: access control seeds + legacy → v3 recovery')
  const {
    addUser,
    adminSetUserPassword,
    changeUserPin,
    ensureSeedUsers,
    getSession,
    loadUsers,
    loginWithPin,
    logout,
    resetUsersToDefaults,
    SEED_USERS,
    validatePassword,
  } = await import('../src/lib/accessControl.ts')

  const ADMIN_SEED = '6254998'
  ok(
    'admin seeds without a forced change',
    SEED_USERS.some(
      (u) => u.name === 'admin' && u.pin === ADMIN_SEED && !u.mustChangePin,
    ),
  )
  ok(
    'peter and pear still must change their default',
    SEED_USERS.filter((u) => u.name === 'peter' || u.name === 'pear').every(
      (u) => u.mustChangePin,
    ),
  )
  ok(
    'matt seed password is ready to use',
    SEED_USERS.some(
      (u) => u.name === 'matt' && u.pin === '626262' && !u.mustChangePin,
    ),
  )

  // A station stranded on the old store with a session for a user that the
  // reseed will not recreate — the exact lockout this bump fixes.
  store.set(
    'ramko-track-users-v2',
    JSON.stringify([{ id: 'u_stale', name: 'admin', pinHash: 'x', role: 'admin' }]),
  )
  store.set(
    'ramko-track-users-v1',
    JSON.stringify([{ id: 'u_older', name: 'admin', pinHash: 'y', role: 'admin' }]),
  )
  store.set(
    'ramko-track-session-v1',
    JSON.stringify({ userId: 'u_stale', name: 'admin', role: 'admin', since: '' }),
  )
  await ensureSeedUsers()
  ok('legacy v1 users store is dropped', !store.has('ramko-track-users-v1'))
  ok('legacy v2 users store is dropped', !store.has('ramko-track-users-v2'))
  ok('stale session does not survive the reseed', getSession() === null)

  const adminSession = await loginWithPin('admin', ADMIN_SEED)
  ok('admin seed signs in after refresh', adminSession !== null)
  ok(
    'admin is not asked to change its password',
    adminSession !== null && !adminSession.mustChangePin,
  )
  const usersBeforeLogout = loadUsers().length
  logout()
  ok('logout clears the session', getSession() === null)
  ok(
    'logout keeps the users store',
    loadUsers().length === usersBeforeLogout && usersBeforeLogout > 0,
  )
  ok(
    'admin can sign in again after logout',
    (await loginWithPin('admin', ADMIN_SEED)) !== null,
  )
  ok('the old 1134 no longer works', (await loginWithPin('admin', '1134')) === null)
  const peterSession = await loginWithPin('peter', '7391')
  ok(
    'peter still must change the team password',
    peterSession !== null && peterSession.mustChangePin === true,
  )

  // Versioned admin rotation: any prior admin hash (including unknown custom
  // passwords) is force-set once when the station is behind ADMIN_PASSWORD_ROTATION.
  const {
    ADMIN_PASSWORD_ROTATION,
  } = await import('../src/lib/accessControl.ts')
  const adminIdForRotate = SEED_USERS.find((u) => u.name === 'admin')!.id
  await addUser('custom-op', 'keep-me', 'operator')
  await changeUserPin(adminIdForRotate, 'totally-unknown-xyz-99', {
    adminOverride: true,
  })
  logout()
  // Simulate John's browser: unknown admin hash, rotation never applied.
  store.set('ramko-track-admin-pw-rotation', '0')
  await ensureSeedUsers()
  ok(
    'versioned rotation unlocks the new admin seed from any prior hash',
    (await loginWithPin('admin', ADMIN_SEED)) !== null,
  )
  ok(
    'unknown prior admin password stops working after rotation',
    (await loginWithPin('admin', 'totally-unknown-xyz-99')) === null,
  )
  ok(
    'rotation version is stamped after apply',
    store.get('ramko-track-admin-pw-rotation') === String(ADMIN_PASSWORD_ROTATION),
  )
  ok(
    'matt survives versioned admin password rotation',
    (await loginWithPin('matt', '626262')) !== null,
  )
  ok(
    'custom users survive versioned admin password rotation',
    (await loginWithPin('custom-op', 'keep-me')) !== null,
  )
  ok(
    'peter survives versioned admin password rotation',
    (await loginWithPin('peter', '7391')) !== null,
  )

  // Once applied, an intentional admin password change must stick.
  await changeUserPin(adminIdForRotate, 'MyNewAdminPass!', {
    adminOverride: true,
  })
  logout()
  await ensureSeedUsers()
  ok(
    'rotation does not re-fire after intentional change',
    (await loginWithPin('admin', 'MyNewAdminPass!')) !== null,
  )
  ok(
    'old seed stays rejected after intentional change',
    (await loginWithPin('admin', ADMIN_SEED)) === null,
  )

  await resetUsersToDefaults()
  ok('reset to defaults clears the session', getSession() === null)
  ok(
    'reset to defaults restores admin seed',
    (await loginWithPin('admin', ADMIN_SEED)) !== null,
  )
  ok(
    'reset stamps the current admin rotation version',
    store.get('ramko-track-admin-pw-rotation') === String(ADMIN_PASSWORD_ROTATION),
  )

  console.log('\nSmoke: word passwords')
  ok('a word is a valid password', validatePassword('correcthorse') === null)
  ok('letters + symbols are allowed', validatePassword('Ramko-Track!42') === null)
  ok('a phrase with spaces is allowed', validatePassword('open the bay') === null)
  ok('admin seed password is valid', validatePassword(ADMIN_SEED) === null)
  ok('too short is rejected', validatePassword('abc') !== null)
  ok('too long is rejected', validatePassword('x'.repeat(65)) !== null)
  ok('padding whitespace is rejected', validatePassword(' word ') !== null)

  const adminId = SEED_USERS.find((u) => u.name === 'admin')!.id
  await changeUserPin(adminId, 'Shopfloor Boss', { adminOverride: true })
  ok(
    'admin can sign in with a word password',
    (await loginWithPin('admin', 'Shopfloor Boss')) !== null,
  )
  ok('the replaced password stops working', (await loginWithPin('admin', ADMIN_SEED)) === null)

  // Admin override sets any account's password without the current one.
  const peterId = SEED_USERS.find((u) => u.name === 'peter')!.id
  const adminActor = {
    userId: adminId,
    name: 'admin',
    role: 'admin' as const,
    since: '',
  }
  await adminSetUserPassword(adminActor, peterId, 'plumtree')
  await assertRejects('a designer cannot set another password', () =>
    adminSetUserPassword(
      { userId: peterId, name: 'peter', role: 'designer', since: '' },
      adminId,
      'takeover',
    ),
  )
  const peterWord = await loginWithPin('peter', 'plumtree')
  ok('admin can set another user password', peterWord !== null)
  ok(
    'an admin-set password clears the forced change',
    peterWord !== null && !peterWord.mustChangePin,
  )

  await addUser('word-user', 'a phrase works', 'operator')
  ok(
    'new accounts accept word passwords',
    (await loginWithPin('word-user', 'a phrase works')) !== null,
  )
  await assertRejects('addUser rejects a 3-character password', () =>
    addUser('too-short', 'abc', 'operator'),
  )

  // The seeded designer defaults stay off-limits for self-service changes.
  await resetUsersToDefaults()
  await assertRejects('peter cannot re-pick the team default', () =>
    changeUserPin(peterId, '7391', { currentPin: '7391' }),
  )
  await changeUserPin(adminId, ADMIN_SEED, { currentPin: ADMIN_SEED })
  ok(
    'admin may keep its seed as its own password',
    (await loginWithPin('admin', ADMIN_SEED)) !== null,
  )

  // Govern's "Change my password" form — open to admins too, and it still
  // insists on the current password.
  await assertRejects('a wrong current password is refused', () =>
    changeUserPin(adminId, 'somethingelse', { currentPin: 'nope' }),
  )
  await changeUserPin(adminId, 'Ramko Admin 24', { currentPin: ADMIN_SEED })
  ok(
    'admin changes its own password with the current one',
    (await loginWithPin('admin', 'Ramko Admin 24')) !== null,
  )
  await changeUserPin(adminId, ADMIN_SEED, { currentPin: 'Ramko Admin 24' })
  ok(
    'admin seed signs in after all of it',
    (await loginWithPin('admin', ADMIN_SEED)) !== null,
  )

  store.delete('ramko-track-users-v3')
  store.delete('ramko-track-session-v1')

  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const os = await import('node:os')
  const {
    listLabelFilesFromZip,
    importLabelFromBytes,
    importAllAsLibraryTemplates,
  } = await import('../src/lib/import/index.ts')
  const {
    libraryIdFromImportPath,
    loadLibrary,
  } = await import('../src/lib/templateLibrary.ts')

  const idA = libraryIdFromImportPath('Bartender1/4x2/ATTENTION_EN.btw')
  const idB = libraryIdFromImportPath('Bartender1/4x2/ATTENTION_EN.btw')
  const idC = libraryIdFromImportPath('Bartender1/4x2/ATTENTION_ES.btw')
  ok('stable import ids', idA === idB && idA !== idC && idA.startsWith('import_'))

  const zipPath = path.join(os.homedir(), 'Downloads', 'Bartender1.zip')
  let zipOk = false
  try {
    await fs.access(zipPath)
    zipOk = true
  } catch {
    /* optional local fixture */
  }
  if (zipOk) {
    const buf = await fs.readFile(zipPath)
    const entries = listLabelFilesFromZip(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    )
    ok('Bartender1.zip has ~29 labels', entries.length >= 28 && entries.length <= 35)
    const byPath = new Map(entries.map((e) => [e.path, e]))
    const items = entries.map((e) => {
      const size = peekPackEntrySize(e.data, e.fileName, e.path)
      return {
        path: e.path,
        name: e.fileName,
        format: 'btw',
        labelWidthMm: size.w,
        labelHeightMm: size.h,
      }
    })
    const fastport = items.find((it) => /Fastport2x1/i.test(it.path))
    ok(
      'zip peek uses TemplateSize (1.8×1) not folder 2x1',
      !!fastport &&
        Math.abs((fastport.labelWidthMm ?? 0) - 1.8 * 25.4) < 0.05 &&
        Math.abs((fastport.labelHeightMm ?? 0) - 25.4) < 0.05,
      fastport
        ? `${fastport.labelWidthMm}x${fastport.labelHeightMm}`
        : 'missing Fastport',
    )
    const load = async (p: string) => {
      const entry = byPath.get(p)!
      return importLabelFromBytes(entry.data, entry.fileName, entry.path)
    }
    const first = await importAllAsLibraryTemplates(items, load, {
      author: 'smoke',
      packName: 'Bartender1.zip',
    })
    ok(
      'pack import saves all',
      first.saved + first.updated === entries.length && first.failed.length === 0,
      `${first.saved}+${first.updated}/${entries.length} fail=${first.failed.length}`,
    )
    const lib = loadLibrary()
    ok(
      'library lists imported templates',
      lib.filter((e) => e.id.startsWith('import_')).length === entries.length,
    )
    const second = await importAllAsLibraryTemplates(items, load, {
      author: 'smoke',
      packName: 'Bartender1.zip',
    })
    ok(
      're-import upserts (no duplicates)',
      second.updated === entries.length &&
        second.saved === 0 &&
        loadLibrary().filter((e) => e.id.startsWith('import_')).length ===
          entries.length,
    )
    const sample = lib[0]?.versions[0]?.doc
    ok(
      'imported doc has size + elements',
      !!sample && sample.size.w > 0 && sample.elements.length >= 1,
    )
  } else {
    ok('Bartender1.zip optional (skipped)', true)
  }

  console.log('\nSmoke: Google Sheets audit helpers')
  {
    const {
      AUDIT_SHEET_HEADERS,
      USERS_SHEET_HEADERS,
      DEFAULT_AUDIT_SPREADSHEET_ID,
      TRACE_TAB,
      USERS_TAB,
      isGoogleSheetsConfigured,
      loadGoogleSheetsPrefs,
      queueSheetUser,
    } = await import('../src/lib/googleSheetsAudit.ts')
    ok(
      'PrintTrace headers start with event_id + printed_at',
      AUDIT_SHEET_HEADERS[0] === 'event_id' &&
        AUDIT_SHEET_HEADERS[1] === 'printed_at' &&
        AUDIT_SHEET_HEADERS.includes('serials') &&
        AUDIT_SHEET_HEADERS.includes('sku') &&
        AUDIT_SHEET_HEADERS.includes('job_id'),
    )
    ok(
      'Users tab headers have username + role (no password)',
      USERS_SHEET_HEADERS[0] === 'username' &&
        USERS_SHEET_HEADERS.includes('role') &&
        USERS_SHEET_HEADERS.includes('created_by') &&
        !USERS_SHEET_HEADERS.some((h) => /pass|pin/i.test(h)),
    )
    ok(
      'defaults point at MasterDataBaseGH PrintTrace/Users',
      Boolean(DEFAULT_AUDIT_SPREADSHEET_ID) &&
        TRACE_TAB === 'PrintTrace' &&
        USERS_TAB === 'Users',
    )
    ok(
      'google client id helper is boolean',
      typeof isGoogleSheetsConfigured() === 'boolean',
    )
    const prefs = loadGoogleSheetsPrefs()
    ok(
      'sheets prefs default to MasterDataBaseGH id',
      prefs.spreadsheetId === DEFAULT_AUDIT_SPREADSHEET_ID &&
        prefs.accessToken === '',
    )
    ok('queueSheetUser is a function', typeof queueSheetUser === 'function')
  }

  console.log('\nSmoke: label thumbnails (SVG)')
  {
    const thumbDoc = createDefaultDocument()
    const svg = renderThumbSvg(thumbDoc)
    ok(
      'svg root with document viewBox',
      svg.startsWith('<svg ') &&
        svg.endsWith('</svg>') &&
        svg.includes(`viewBox="0 0 ${thumbDoc.size.w} ${thumbDoc.size.h}"`) &&
        svg.includes('preserveAspectRatio="xMidYMid meet"'),
      svg.slice(0, 120),
    )
    ok('no fixed width/height on the root', !/<svg [^>]*\swidth=/.test(svg))
    ok('default white label background', svg.includes('fill="#ffffff"'))

    // Every interpolated string has to survive XML, or the whole card breaks.
    const escaped = renderThumbSvg({
      ...thumbDoc,
      name: 'Acme & Sons <Labels>',
      elements: [
        {
          id: 'el_amp',
          type: 'text',
          x: 2,
          y: 2,
          w: 60,
          h: 6,
          value: '{{brand}} & Co <Ltd> "x"',
          fontSize: 3,
          fontFamily: 'Arial',
        } satisfies TextElement,
      ],
      sampleData: { brand: 'R&D' },
    })
    ok(
      'text value is XML-escaped',
      escaped.includes('R&amp;D &amp; Co &lt;Ltd&gt; &quot;x&quot;') &&
        !escaped.includes('<Ltd>'),
    )
    ok(
      'document name is XML-escaped',
      escaped.includes('Acme &amp; Sons &lt;Labels&gt;'),
    )

    const barcodeDoc = {
      ...thumbDoc,
      elements: [
        {
          id: 'el_bc',
          type: 'barcode',
          x: 4,
          y: 4,
          w: 40,
          h: 16,
          value: '{{sku}}',
          symbology: 'code128',
        } satisfies BarcodeElement,
        {
          id: 'el_qr',
          type: 'barcode',
          x: 50,
          y: 4,
          w: 16,
          h: 16,
          value: 'QR-PAYLOAD',
          symbology: 'qrcode',
        } satisfies BarcodeElement,
      ],
    }
    const bars = renderThumbSvg(barcodeDoc)
    const barCount = (bars.match(/<rect /g) ?? []).length
    ok('barcode draws bars/modules', barCount > 8, `${barCount} rects`)
    ok('barcode render is deterministic', bars === renderThumbSvg(barcodeDoc))
    ok(
      'a different value gives a different pattern',
      bars !==
        renderThumbSvg({ ...barcodeDoc, sampleData: { ...thumbDoc.sampleData, sku: 'OTHER-SKU' } }),
    )

    const uri = thumbDataUri(thumbDoc)
    ok('data uri prefix', uri.startsWith('data:image/svg+xml;charset=utf-8,'))
    ok('data uri is percent-encoded, not base64', uri.includes('%3Csvg'))

    // A bad element must degrade to nothing, never break the card.
    const brokenDoc = {
      ...thumbDoc,
      elements: [
        { id: 'el_bogus', type: 'donut', x: 1, y: 1, w: 5, h: 5 } as unknown as LabelElement,
        {
          id: 'el_boom',
          type: 'text',
          x: 1,
          y: 10,
          w: 20,
          h: 5,
          fontSize: 3,
          fontFamily: 'Arial',
          get value(): string {
            throw new Error('boom')
          },
        } as unknown as LabelElement,
        {
          id: 'el_ok',
          type: 'rect',
          x: 1,
          y: 20,
          w: 20,
          h: 5,
          stroke: '#000',
        } satisfies RectElement,
      ],
    }
    let broken = ''
    assert('a bogus/throwing element does not crash the render', () => {
      broken = renderThumbSvg(brokenDoc)
      if (!broken.endsWith('</svg>')) throw new Error('truncated svg')
    })
    ok('good elements still render beside a bad one', broken.includes('y="20"'))

    for (const t of LABEL_TEMPLATES) {
      const tSvg = renderThumbSvg(t.build())
      ok(
        `thumb ${t.id} non-empty`,
        tSvg.length > 200 && tSvg.includes('</svg>'),
        `${tSvg.length} chars`,
      )
    }
  }

  console.log('\nSmoke: photo crop geometry')
  {
    // A 40×20 mm photo placed at 10,5 showing a 800×400 px source image.
    const box = { x: 10, y: 5, w: 40, h: 20 }
    const src = { w: 800, h: 400 }

    const mid = photoCropRect(box, { x: 20, y: 10, w: 10, h: 5 })
    ok('crop keeps the drawn box when it is inside the photo', Boolean(mid))
    if (mid) {
      ok(
        'mm box maps to 0–1 image units',
        mid.norm.x === 0.25 &&
          mid.norm.y === 0.25 &&
          mid.norm.w === 0.25 &&
          mid.norm.h === 0.25,
        JSON.stringify(mid.norm),
      )
      const px = normRectToSourcePixels(src.w, src.h, mid.norm)
      ok(
        'image units map to source pixels',
        px.sx === 200 && px.sy === 100 && px.sw === 200 && px.sh === 100,
        JSON.stringify(px),
      )
    }

    const spill = photoCropRect(box, { x: -30, y: -30, w: 200, h: 200 })
    ok(
      'a drag past the edges clamps to the whole photo',
      Boolean(spill) &&
        spill!.rect.x === 10 &&
        spill!.rect.y === 5 &&
        spill!.rect.w === 40 &&
        spill!.rect.h === 20,
      JSON.stringify(spill?.rect),
    )
    if (spill) {
      const px = normRectToSourcePixels(src.w, src.h, spill.norm)
      ok(
        'a full-photo crop covers every source pixel',
        px.sx === 0 && px.sy === 0 && px.sw === 800 && px.sh === 400,
        JSON.stringify(px),
      )
    }

    ok(
      'a hairline drag is not a crop',
      photoCropRect(box, {
        x: 20,
        y: 10,
        w: MIN_CROP_MM / 2,
        h: MIN_CROP_MM / 2,
      }) === null,
    )
    ok(
      'a zero-size drag is not a crop',
      photoCropRect(box, { x: 20, y: 10, w: 0, h: 0 }) === null,
    )
    ok(
      'a photo with no size is not croppable',
      photoCropRect({ x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: 5, h: 5 }) ===
        null,
    )

    // Bottom-right corner: the rect must stay inside the source bitmap.
    const corner = photoCropRect(box, { x: 45, y: 20, w: 5, h: 5 })
    if (corner) {
      const px = normRectToSourcePixels(src.w, src.h, corner.norm)
      ok(
        'a corner crop stays inside the bitmap',
        px.sx + px.sw <= src.w && px.sy + px.sh <= src.h,
        JSON.stringify(px),
      )
    }

    // Same rect for the crop and the punch-out → the hole lines up exactly.
    const drawn = { x: 22.5, y: 11.25, w: 7.5, h: 3.75 }
    const a = photoCropRect(box, drawn)
    const b = photoCropRect(box, drawn)
    ok(
      'crop and punch-out resolve to the same pixels',
      JSON.stringify(normRectToSourcePixels(src.w, src.h, a!.norm)) ===
        JSON.stringify(normRectToSourcePixels(src.w, src.h, b!.norm)),
    )
  }

  console.log('\nSmoke: scan OCR word split')
  {
    const {
      checklistItemsFromScan,
      extractWordsFromLines,
      planAssetsFromScan,
    } = await import('../src/lib/scan.ts')

    ok(
      'HELLO BIG WORLD splits into 3 words',
      JSON.stringify(extractWordsFromLines(['HELLO BIG WORLD'])) ===
        JSON.stringify(['HELLO', 'BIG', 'WORLD']),
    )

    const ocrItems = checklistItemsFromScan({
      text: 'HELLO BIG WORLD',
      source: 'ocr',
      lines: ['HELLO BIG WORLD'],
    })
    ok(
      'OCR checklist is 3 separate text items',
      ocrItems.length === 3 &&
        ocrItems.every((it) => it.kind === 'text') &&
        ocrItems.map((it) => it.value).join(' ') === 'HELLO BIG WORLD',
      JSON.stringify(ocrItems),
    )

    const ocrAssets = planAssetsFromScan({
      text: 'HELLO BIG WORLD',
      source: 'ocr',
      lines: ['HELLO BIG WORLD'],
    })
    ok(
      'OCR planAssets yields 3 text assets',
      ocrAssets.length === 3 &&
        ocrAssets.every((a) => a.kind === 'text') &&
        ocrAssets.map((a) => a.value).join('|') === 'HELLO|BIG|WORLD',
      JSON.stringify(ocrAssets),
    )

    const barcodeAssets = planAssetsFromScan({
      text: '012345678905',
      source: 'barcode',
      symbology: 'upca',
      lines: ['HELLO BIG WORLD'],
    })
    ok(
      'decoded barcode stays one barcode asset',
      barcodeAssets.filter((a) => a.kind === 'barcode').length === 1 &&
        barcodeAssets.find((a) => a.kind === 'barcode')?.value ===
          '012345678905',
      JSON.stringify(barcodeAssets),
    )
    ok(
      'words near a barcode still split',
      barcodeAssets.filter((a) => a.kind === 'text').map((a) => a.value).join('|') ===
        'HELLO|BIG|WORLD',
      JSON.stringify(barcodeAssets),
    )

    const digitLine = checklistItemsFromScan({
      text: '123456789012',
      source: 'ocr',
      lines: ['123456789012'],
    })
    ok(
      'digit-only OCR line stays a single barcode item',
      digitLine.length === 1 &&
        digitLine[0]?.kind === 'barcode' &&
        digitLine[0]?.value === '123456789012',
      JSON.stringify(digitLine),
    )
  }

  console.log(`\n${'—'.repeat(40)}`)
  console.log(`Passed: ${passed}, Failed: ${failed}`)
  process.exit(failed > 0 ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
