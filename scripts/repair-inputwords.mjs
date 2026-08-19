/**
 * Repair INPUT WORDS templates — full-label centered auto-fit {{word}}.
 * Run: node scripts/repair-inputwords.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const statePath = path.join(ROOT, 'server/data/ramko-state.json')

const TARGETS = [
  {
    fs01: '\\\\FS01\\production\\RamkoPrintServer\\templates\\1x1\\INPUTWORDS_1x1.ramko.json',
    match: (t) =>
      String(t.id || '').includes('inputwords-1x1') ||
      String(t.name || '') === 'INPUTWORDS_1x1',
    name: 'INPUTWORDS_1x1',
    w: 25.4,
    h: 25.4,
    dpi: 300,
  },
  {
    fs01: '\\\\FS01\\production\\RamkoPrintServer\\templates\\1x0.5\\INPUTWORDS_1x0.5-2-columns.ramko.json',
    match: (t) =>
      String(t.id || '').includes('inputwords-1x0-5') ||
      String(t.name || '').includes('INPUTWORDS_1x0.5'),
    name: 'INPUTWORDS_1x0.5 2 columns',
    w: 25.4,
    h: 12.7,
    dpi: 300,
  },
  {
    fs01: '\\\\FS01\\production\\RamkoPrintServer\\templates\\2x1\\inputword.ramko.json',
    match: (t) =>
      String(t.id || '').includes('inputword_') ||
      String(t.name || '').toLowerCase() === 'inputword',
    name: 'inputword',
    w: 45.72,
    h: 25.4,
    dpi: 300,
  },
  {
    fs01: '\\\\FS01\\production\\RamkoPrintServer\\templates\\4x2\\INPUT-WORDS.ramko.json',
    match: (t) =>
      String(t.id || '').includes('input-words') ||
      String(t.name || '') === 'INPUT WORDS',
    name: 'INPUT WORDS',
    w: 101.6,
    h: 50.8,
    dpi: 300,
  },
]

function buildDoc(base, spec) {
  const margin = Math.min(1.5, Math.min(spec.w, spec.h) * 0.08)
  const boxW = Math.max(4, spec.w - margin * 2)
  const boxH = Math.max(4, spec.h - margin * 2)
  // Preferred ceiling — autoFit shrinks so the wrapped run stays inside the box.
  const preferred = Math.round(Math.min(boxH * 0.85, boxW * 0.55) * 10) / 10
  const id = `text_word_${Date.now().toString(36)}`
  const elements = [
    {
      id: `rect_border_${Date.now().toString(36)}`,
      type: 'rect',
      x: 0,
      y: 0,
      w: spec.w,
      h: spec.h,
      fill: 'transparent',
      stroke: '#0B1F1A',
      strokeWidth: 0.3,
    },
    {
      id,
      type: 'text',
      x: margin,
      y: margin,
      w: boxW,
      h: boxH,
      value: '{{word}}',
      refName: 'word',
      promptReq: true,
      fontSize: preferred,
      minFontSize: 2,
      autoFit: true,
      align: 'center',
      bold: true,
      wrap: true,
      fontFamily: 'Arial, Helvetica, sans-serif',
      color: '#000000',
    },
  ]
  return {
    ...(base || {}),
    name: spec.name,
    size: { w: spec.w, h: spec.h },
    dpi: spec.dpi,
    sampleData: { ...(base?.sampleData || {}), word: '18/08' },
    printForm: [
      {
        id: `pf_el_${id}`,
        key: 'word',
        label: 'word',
        type: 'text',
        required: true,
      },
      {
        id: 'pf_copies',
        key: 'copies',
        label: 'Labels to print',
        type: 'number',
        required: true,
        defaultValue: '1',
      },
    ],
    elements,
  }
}

const s = JSON.parse(fs.readFileSync(statePath, 'utf8'))
const now = new Date().toISOString()

for (const spec of TARGETS) {
  const tpl =
    Object.values(s.templates).find(spec.match) ||
    null
  const prevDoc = tpl?.doc || null
  const doc = buildDoc(prevDoc, spec)

  if (tpl) {
    tpl.doc = doc
    tpl.name = spec.name
    tpl.revision = (tpl.revision || 0) + 1
    tpl.savedAt = now
    tpl.savedBy = 'repair-inputwords'
    console.log('state', tpl.id, 'rev', tpl.revision)
  } else {
    console.warn('no relay template for', spec.name)
  }

  try {
    fs.writeFileSync(spec.fs01, JSON.stringify(doc, null, 2))
    console.log('FS01', spec.fs01)
  } catch (err) {
    console.warn('FS01 fail', spec.name, err.message)
  }

  if (tpl) {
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
          by: 'repair-inputwords',
        }),
      })
      console.log('relay', tpl.id, res.status)
    } catch (err) {
      console.warn('relay fail', err.message)
    }
  }
}

s.updatedAt = now
s.version = (s.version || 1) + 1
fs.writeFileSync(statePath, JSON.stringify(s, null, 2))
console.log('done')
