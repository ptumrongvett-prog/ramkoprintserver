/**
 * Rebuild 3M Tape Primer 94 — fill 4×2 at 300 DPI with larger type.
 * Run: node scripts/repair-3m-primer-4x2.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const statePath = path.join(ROOT, 'server/data/ramko-state.json')

const W = 101.6
const H = 50.8
const margin = 2
const mid = 50
const leftW = mid - margin - 2
const rightX = mid + 1
const rightW = W - rightX - margin
const FONT = 'Arial, Helvetica, sans-serif'

let n = 0
const id = (p) => `${p}_3mfix_${Date.now().toString(36)}_${++n}`

function clampEl(el) {
  const next = { ...el }
  next.x = Math.max(margin, Math.min(next.x, W - margin - 2))
  next.y = Math.max(1, Math.min(next.y, H - 2))
  next.w = Math.min(next.w, W - next.x - margin)
  next.h = Math.min(next.h, H - next.y - 1)
  return next
}

function text(x, y, w, h, value, fontSize, extra = {}) {
  return clampEl({
    id: id('text'),
    type: 'text',
    x,
    y,
    w,
    h,
    value,
    fontSize,
    fontFamily: FONT,
    color: '#000000',
    wrap: true,
    ...extra,
  })
}

const s = JSON.parse(fs.readFileSync(statePath, 'utf8'))
const tpl =
  s.templates['import_3m-tape-primer-94_1ol6wdl'] ||
  Object.values(s.templates).find((t) =>
    String(t.id || '').includes('3m-tape-primer-94'),
  )
if (!tpl?.doc) {
  console.error('3M template import_3m-tape-primer-94_* not found')
  process.exit(1)
}

const elements = [
  {
    id: id('rect'),
    type: 'rect',
    x: 0.8,
    y: 0.8,
    w: W - 1.6,
    h: H - 1.6,
    fill: 'transparent',
    stroke: '#000000',
    strokeWidth: 0.4,
  },
  // LEFT — larger type to fill 4×2
  text(3, 2, leftW, 4.5, 'PRODUCT NAME :', 3.2, { bold: true, wrap: false }),
  text(3, 6.5, leftW, 6, '3M Tape Primer 94', 3.4, { bold: true }),
  text(3, 13.5, leftW, 4.5, 'PRODUCT CODE :', 3.2, { bold: true, wrap: false }),
  text(3, 18, leftW, 5, '5096A', 3.4, { wrap: false }),
  text(3, 24, leftW, 4.5, 'NET CONTENT: 3.3 oz', 3.0, {
    bold: true,
    wrap: false,
  }),
  text(3, 29.5, leftW, 4.5, 'CHEMICAL INFORMATION:', 2.8, {
    bold: true,
    wrap: false,
  }),
  text(
    3,
    34,
    leftW,
    14.5,
    '- VOC Content: >250 g/L\n- Flashpoint: -4F (-20C)\n- Appearance: Clear light yellow to dark orange',
    2.5,
  ),
  // RIGHT
  text(rightX, 2, rightW, 4.5, 'PRECAUTIONARY', 3.0, {
    bold: true,
    wrap: false,
  }),
  text(
    rightX,
    6.5,
    rightW,
    15,
    '- Keep away from heat/sparks/open flames\n- Use only outdoors or in well-ventilated area\n- Wear protective gloves/eye protection\n- Store in a cool, dry place (60-80F / 15-27C)\n- Keep container tightly closed',
    2.3,
  ),
  text(rightX, 22, rightW, 4.5, 'Hazard Information', 2.9, {
    bold: true,
    wrap: false,
  }),
  text(
    rightX,
    26.5,
    rightW,
    9.5,
    '- Highly flammable liquid and vapor\n- May cause drowsiness or dizziness\n- Causes skin and eye irritation',
    2.3,
  ),
  text(rightX, 36.5, 30, 3.8, 'EXPIRATION DATE:', 2.3, {
    bold: true,
    wrap: false,
  }),
  clampEl({
    id: id('datetime'),
    type: 'datetime',
    x: rightX + 30,
    y: 36.5,
    w: Math.max(12, rightW - 30),
    h: 3.8,
    format: 'MM/DD/YYYY',
    fontSize: 2.3,
    fontFamily: FONT,
    color: '#000000',
    refName: 'expiredate',
    promptReq: true,
    sourceField: 'expiredate',
  }),
  text(rightX, 40.5, rightW, 3.5, 'MANUFACTURER: 3M Company', 2.2, {
    wrap: false,
  }),
  text(rightX, 44, rightW, 3.5, 'EMERGENCY CONTACT: 1(800)364-3577', 2.0, {
    wrap: false,
  }),
  text(rightX, 47.2, 24, 3.2, 'Lot Number :', 2.3, {
    bold: true,
    wrap: false,
  }),
  text(rightX + 24, 47.2, Math.max(10, rightW - 24), 3.2, '{{lot}}', 2.3, {
    wrap: false,
    refName: 'lot',
    promptReq: true,
  }),
]

const doc = {
  ...tpl.doc,
  name: '3M Tape Primer 94',
  size: { w: W, h: H },
  stockId: '4x2',
  dpi: 300,
  sampleData: { ...(tpl.doc.sampleData || {}), lot: '', expiredate: '' },
  elements,
}

tpl.doc = doc
tpl.name = '3M Tape Primer 94'
tpl.revision = (tpl.revision || 0) + 1
tpl.savedAt = new Date().toISOString()
tpl.savedBy = 'repair-3m-4x2'
s.updatedAt = tpl.savedAt
s.version = (s.version || 1) + 1
fs.writeFileSync(statePath, JSON.stringify(s, null, 2))
console.log('wrote state', tpl.id, 'rev', tpl.revision)

const fs01 =
  '\\\\FS01\\production\\RamkoPrintServer\\templates\\4x2\\3M-Tape-Primer-94.ramko.json'
try {
  fs.writeFileSync(fs01, JSON.stringify(doc, null, 2))
  console.log('wrote FS01')
} catch (err) {
  console.warn('FS01 write failed:', err.message)
}

try {
  const res = await fetch('http://127.0.0.1:17777/templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: tpl.id,
      name: tpl.name,
      folderId: tpl.folderId,
      folderName: tpl.folderName,
      doc,
      by: 'repair-3m-4x2',
    }),
  })
  console.log('relay', res.status, await res.text().then((t) => t.slice(0, 200)))
} catch (err) {
  console.warn('relay unreachable:', err.message)
}

const maxR = Math.max(
  ...elements.filter((e) => e.type !== 'rect').map((e) => e.x + e.w),
)
console.log(
  `done · id=${tpl.id} · els=${elements.length} · maxRight=${maxR.toFixed(1)}mm · dpi=300 · larger type`,
)
