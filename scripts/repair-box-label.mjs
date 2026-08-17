/**
 * One-shot: rebuild broken BarTender-imported Box Label into a real layout.
 * Run: node scripts/repair-box-label.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const statePath = path.join(ROOT, 'server/data/ramko-state.json')

const FONT = 'Arial Black, Arial, sans-serif'
const COLOR = '#000000'
let n = 0
const id = (p) => `${p}_boxfix_${Date.now().toString(36)}_${++n}`

function label(x, y, w, h, value, fontSize, extra = {}) {
  return {
    id: id('text'),
    type: 'text',
    x,
    y,
    w,
    h,
    value,
    fontSize,
    fontFamily: FONT,
    color: COLOR,
    wrap: false,
    ...extra,
  }
}

function field(x, y, w, h, value, fontSize, refName, extra = {}) {
  return label(x, y, w, h, value, fontSize, {
    refName,
    promptReq: true,
    wrap: true,
    ...extra,
  })
}

const s = JSON.parse(fs.readFileSync(statePath, 'utf8'))
const tpl = s.templates['import_box-label_17jx0t8']
if (!tpl?.doc) {
  console.error('Box Label template not found')
  process.exit(1)
}

const size = { w: 101.6, h: 76.2 }
const m = 5
const labelW = 28
const valueX = m + labelW + 2
const valueW = size.w - valueX - m
const rowH = 8
const fsRow = 3.6
let y = m

const elements = [
  {
    id: id('rect'),
    type: 'rect',
    x: 1.5,
    y: 1.5,
    w: size.w - 3,
    h: size.h - 3,
    fill: 'transparent',
    stroke: '#000000',
    strokeWidth: 0.5,
  },
  label(m, y, size.w - 2 * m, 10, 'RAMKO INJECTION', 6.2, {
    bold: true,
    align: 'left',
  }),
]

y = m + 12
const rows = [
  ['COMPANY :', '{{txtCustomer}}', 'txtCustomer'],
  ['P.O# :', '{{txtPO}}', 'txtPO'],
  ['PART NO :', '{{part}}', 'part'],
  ['REV :', '{{txtREV}}', 'txtREV'],
  ['QUANTITY :', '{{txtQTY}}', 'txtQTY'],
  ['JOB# :', '{{txtJob}}', 'txtJob'],
]

for (const [lab, val, key] of rows) {
  const extraH = key === 'txtREV' ? 4 : 0
  elements.push(label(m, y, labelW, rowH, lab, fsRow, { bold: true }))
  elements.push(
    field(valueX, y, valueW, rowH + extraH, val, fsRow, key, {
      bold: key === 'part',
    }),
  )
  y += rowH + (key === 'txtREV' ? 2 : 0.5)
}

const doc = {
  ...tpl.doc,
  name: 'Box Label',
  size,
  stockId: '4x3',
  dpi: 300,
  sampleData: {
    txtCustomer: 'TESLA',
    txtPO: '25212',
    part: '1003692-00-C SV',
    txtREV: 'BRKT - ROCKER SUPPORT FR LH',
    txtQTY: '10',
    txtJob: '25425',
  },
  elements,
}

const body = {
  id: tpl.id,
  name: tpl.name,
  folderId: tpl.folderId,
  folderName: tpl.folderName,
  doc,
  by: 'repair-box-label',
}

let res
let json = null
try {
  res = await fetch('http://127.0.0.1:17777/templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  json = await res.json().catch(() => null)
  console.log(res.status, json)
} catch (err) {
  console.warn('Relay unreachable:', err instanceof Error ? err.message : err)
  res = { ok: false, status: 0 }
}

if (!res.ok) {
  // Fallback: write state file directly (restart relay to reload).
  tpl.doc = doc
  tpl.revision = (tpl.revision || 0) + 1
  tpl.savedAt = new Date().toISOString()
  tpl.savedBy = 'repair-box-label'
  s.updatedAt = tpl.savedAt
  s.version = (s.version || 1) + 1
  fs.writeFileSync(statePath, JSON.stringify(s, null, 2))
  console.log(
    `Wrote state file directly (rev ${tpl.revision}) — restart relay so stations pick it up`,
  )
  process.exit(0)
}

console.log(
  `Box Label rebuilt: ${elements.length} elements, dpi 300, no BarTender preview PNG`,
)
