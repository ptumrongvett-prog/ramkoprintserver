import fs from 'node:fs'

const p = 'src/components/BatchPrintPanel.tsx'
let s = fs.readFileSync(p, 'utf8')
const startMarker = '      <section className="data-section" id="print-form">'
const start = s.indexOf(startMarker)
if (start < 0) throw new Error('start not found')

const afterStart = s.slice(start)
const codeGateRel = afterStart.search(/\r?\n\s*\{codeGate \? \(/)
if (codeGateRel < 0) throw new Error('codeGate not found after print-form')

// Find the </section> that closes print-form (last </section> before codeGate)
const beforeGate = afterStart.slice(0, codeGateRel)
const closeRel = beforeGate.lastIndexOf('</section>')
if (closeRel < 0) throw new Error('closing section not found')
const closeEnd =
  closeRel +
  '</section>'.length +
  (beforeGate.slice(closeRel + '</section>'.length).match(/^\r?\n\r?\n/)?.[0]
    .length || 0)

const block = afterStart.slice(0, closeEnd)
const restAfter = afterStart.slice(closeEnd)
s = s.slice(0, start) + restAfter

const anchor = '      <section className="print-control">'
const ai = s.indexOf(anchor)
if (ai < 0) throw new Error('anchor not found')
const nl = s.includes('\r\n') ? '\r\n' : '\n'
s = s.slice(0, ai) + block.trimEnd() + nl + nl + s.slice(ai)
fs.writeFileSync(p, s)
console.log('OK moved print-form before print-control')
