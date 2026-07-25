/**
 * Relay + central state tests. Run: npm run test:relay
 *
 * Boots a real relay on a spare port against a throwaway state file, hammers it
 * the way a shop floor does (many stations allocating at once), and checks the
 * two properties that matter: no barcode is ever issued twice, and the state
 * file survives concurrent writes.
 */

import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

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

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

/** Minimal stand-in for a printer's raw port 9100. */
function fakePrinter(): Promise<{ port: number; received: string[]; close: () => void }> {
  const received: string[] = []
  return new Promise((resolve) => {
    const srv = net.createServer((socket) => {
      const chunks: Buffer[] = []
      socket.on('data', (c) => chunks.push(c))
      socket.on('end', () => received.push(Buffer.concat(chunks).toString('utf8')))
    })
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      resolve({
        port: typeof addr === 'object' && addr ? addr.port : 0,
        received,
        close: () => srv.close(),
      })
    })
  })
}

async function waitForHealth(base: string, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/health`)
      if (res.ok) return (await res.json()) as Record<string, unknown>
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`Relay never became healthy at ${base}`)
}

async function post(base: string, route: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  return { status: res.status, json: (await res.json()) as any }
}

async function req(
  base: string,
  method: string,
  route: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers:
      body !== undefined
        ? { 'Content-Type': 'application/json', ...headers }
        : { ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const ct = res.headers.get('content-type') ?? ''
  if (ct.includes('text/csv')) {
    const text = await res.text()
    return { status: res.status, json: { csv: text } as any, headers: res.headers }
  }
  return {
    status: res.status,
    json: (await res.json().catch(() => ({}))) as any,
    headers: res.headers,
  }
}

const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ramko-relay-test-'))
const stateFile = path.join(dataDir, 'ramko-state.json')
const port = await freePort()
const base = `http://127.0.0.1:${port}`
const RELAY_BIN = path.join(ROOT, 'server', 'relay.mjs')
/** Clear site config token/auditKey so unauthenticated LAN tests stay green. */
function openRelayArgs(extra: string[] = []) {
  return [
    RELAY_BIN,
    '--host',
    '127.0.0.1',
    '--token',
    '',
    '--audit-key',
    '',
    ...extra,
  ]
}

const relay = spawn(
  process.execPath,
  openRelayArgs(['--port', String(port), '--state', stateFile]),
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
)
let relayLog = ''
relay.stdout.on('data', (d) => (relayLog += d))
relay.stderr.on('data', (d) => (relayLog += d))

function shutdown() {
  relay.kill('SIGTERM')
}
process.on('exit', shutdown)

try {
  console.log(`Relay test on ${base}`)
  console.log(`  state: ${stateFile}\n`)

  console.log('Relay: health')
  const health = (await waitForHealth(base)) as any
  ok('health ok', health.ok === true && health.service === 'ramko-relay')
  ok('state file reported', typeof health.state?.file === 'string')

  console.log('\nRelay: two stations (curl-style) get unique contiguous numbers')
  const [stationA, stationB] = await Promise.all([
    post(base, '/serial/allocate', {
      counterId: 'two-station::serial',
      count: 3,
      step: 1,
      start: 1,
      by: 'station-alpha',
    }),
    post(base, '/serial/allocate', {
      counterId: 'two-station::serial',
      count: 3,
      step: 1,
      start: 1,
      by: 'station-beta',
    }),
  ])
  const twoStation = [...(stationA.json.values as number[]), ...(stationB.json.values as number[])]
  ok('both stations 200', stationA.status === 200 && stationB.status === 200)
  ok('six unique values', new Set(twoStation).size === 6, twoStation.join(','))
  ok(
    'union contiguous from seed',
    [...twoStation].sort((a, b) => a - b).every((v, i) => v === 1 + i),
    twoStation.join(','),
  )

  console.log('\nRelay: concurrent serial allocation (50 parallel × 4)')
  const PARALLEL = 50
  const PER_CALL = 4
  const responses = await Promise.all(
    Array.from({ length: PARALLEL }, (_, i) =>
      post(base, '/serial/allocate', {
        counterId: 'race::serial',
        count: PER_CALL,
        step: 1,
        start: 1000,
        by: `station-${i}`,
      }),
    ),
  )

  ok(
    'every request succeeded',
    responses.every((r) => r.status === 200 && r.json.ok === true),
    responses.find((r) => r.status !== 200)?.json?.error,
  )

  const blocks: number[][] = responses.map((r) => r.json.values as number[])
  const all = blocks.flat()

  ok('total count', all.length === PARALLEL * PER_CALL, `got ${all.length}`)
  ok(
    'no duplicates across stations',
    new Set(all).size === all.length,
    `${all.length - new Set(all).size} duplicate(s)`,
  )

  const sorted = [...all].sort((a, b) => a - b)
  ok('starts at seed', sorted[0] === 1000, String(sorted[0]))
  ok(
    'union is contiguous — no gaps',
    sorted.every((v, i) => v === 1000 + i),
    `first gap near ${sorted.find((v, i) => v !== 1000 + i)}`,
  )
  ok(
    'each block is contiguous',
    blocks.every((b) => b.length === PER_CALL && b.every((v, i) => v === b[0]! + i)),
  )
  ok(
    'blocks do not interleave',
    new Set(blocks.map((b) => b[0])).size === PARALLEL,
  )

  const after = await fetch(`${base}/serial`).then((r) => r.json() as any)
  ok(
    'persisted cursor matches',
    after.counters['race::serial'].next === 1000 + PARALLEL * PER_CALL,
    String(after.counters['race::serial']?.next),
  )

  console.log('\nRelay: state file is valid JSON after the storm')
  const onDisk = JSON.parse(await fs.readFile(stateFile, 'utf8'))
  ok('file parses', typeof onDisk === 'object' && onDisk !== null)
  ok(
    'file cursor matches memory',
    onDisk.counters['race::serial'].next === 1000 + PARALLEL * PER_CALL,
  )
  ok('no temp files left behind', (await fs.readdir(dataDir)).every((f) => !f.endsWith('.tmp')))

  console.log('\nRelay: durability across restart')
  const beforeRestart = onDisk.counters['race::serial'].next
  relay.kill('SIGTERM')
  await new Promise((r) => relay.once('exit', r))
  const relay2 = spawn(
    process.execPath,
    openRelayArgs(['--port', String(port), '--state', stateFile]),
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  relay2.stdout.on('data', (d) => (relayLog += d))
  relay2.stderr.on('data', (d) => (relayLog += d))
  process.on('exit', () => relay2.kill('SIGTERM'))
  await waitForHealth(base)
  const resumed = await post(base, '/serial/allocate', {
    counterId: 'race::serial',
    count: 1,
    start: 1000,
  })
  ok(
    'resumes where it stopped',
    resumed.json.values[0] === beforeRestart,
    `${resumed.json.values[0]} vs ${beforeRestart}`,
  )

  console.log('\nRelay: second writer is refused')
  const clash = spawn(
    process.execPath,
    openRelayArgs(['--port', String(await freePort()), '--state', stateFile]),
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let clashOut = ''
  clash.stdout.on('data', (d) => (clashOut += d))
  clash.stderr.on('data', (d) => (clashOut += d))
  const clashCode = await new Promise<number>((r) => clash.once('exit', (c) => r(c ?? -1)))
  ok('exits non-zero', clashCode !== 0, `code ${clashCode}`)
  ok('explains why', /already owns/i.test(clashOut), clashOut.trim().slice(0, 120))

  console.log('\nRelay: print forwarding')
  const printer = await fakePrinter()
  const printed = await post(base, '/print', {
    payload: '^XA^FO50,50^A0N,30,30^FDRelay test^FS^XZ',
    host: '127.0.0.1',
    port: printer.port,
  })
  ok('print ok', printed.status === 200 && printed.json.ok === true, printed.json?.error)
  await new Promise((r) => setTimeout(r, 150))
  ok('printer got the ZPL', printer.received.join('').includes('Relay test'))
  printer.close()

  console.log('\nRelay: unreachable printer fails fast, does not hang')
  const deadPort = await freePort()
  const t0 = Date.now()
  const deadPrint = await post(base, '/print', {
    payload: '^XA^XZ',
    host: '127.0.0.1',
    port: deadPort,
    timeoutMs: 1500,
  })
  ok('returns an error', deadPrint.status >= 400 && deadPrint.json.ok === false)
  ok('within timeout budget', Date.now() - t0 < 5000, `${Date.now() - t0}ms`)
  ok('error is actionable', /refused|unreachable|did not answer/i.test(deadPrint.json.error ?? ''), deadPrint.json.error)

  console.log('\nRelay: templates + audit share the safe-write path')
  const tpl = await post(base, '/templates', {
    id: 'shared-1',
    name: 'Shared label',
    doc: { version: 1, name: 'Shared label', elements: [] },
    masterSource: {
      enabled: true,
      counterId: 'shared-1::serial',
      serialField: 'serial',
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: 'admin',
    },
  })
  ok('template saved', tpl.json.ok === true && tpl.json.template.revision === 1)
  const templateRead = await fetch(`${base}/templates`).then((r) => r.json() as any)
  const shared = templateRead.templates.find((t: any) => t.id === 'shared-1')
  ok(
    'master source survives central refresh',
    shared?.masterSource?.enabled === true &&
      shared.masterSource.counterId === 'shared-1::serial' &&
      shared.masterSource.serialField === 'serial',
  )
  const auditWrites = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      post(base, '/audit', {
        entries: [{ id: `a${i}`, at: new Date().toISOString(), user: `u${i}`, action: 'print', detail: 'x' }],
      }),
    ),
  )
  ok('all audit posts ok', auditWrites.every((r) => r.json.ok === true))
  const auditRead = await fetch(`${base}/audit?limit=100`).then((r) => r.json() as any)
  const postedIds = new Set(
    auditRead.entries.filter((e: any) => /^a\d+$/.test(e.id)).map((e: any) => e.id),
  )
  // Template check-ins also append audit — require the 20 posted ids, not exact length.
  ok('20 posted audit ids stored', postedIds.size === 20, String(postedIds.size))
  ok(
    'audit ids unique overall',
    new Set(auditRead.entries.map((e: any) => e.id)).size === auditRead.entries.length,
  )

  console.log('\nRelay: indefinite research JSONL (append + export + no wipe)')
  const researchPage = await fetch(`${base}/audit/research?limit=50`).then((r) => r.json() as any)
  ok('research query ok', researchPage.ok === true && Array.isArray(researchPage.entries))
  const researchIds = new Set(
    (researchPage.entries as any[]).filter((e) => /^a\d+$/.test(e.id)).map((e) => e.id),
  )
  ok('research includes posted print ids', researchIds.size >= 1, String(researchIds.size))
  const statusRes = await fetch(`${base}/audit/status`).then((r) => r.json() as any)
  ok(
    'audit status has bytes + soft limit',
    typeof statusRes.bytes === 'number' &&
      typeof statusRes.limitBytes === 'number' &&
      statusRes.limitBytes >= 1024 * 1024,
  )
  ok('status does not auto-delete', statusRes.warn === false || typeof statusRes.message === 'string')
  const exportCsv = await fetch(`${base}/audit/research/export?format=csv`)
  const exportText = await exportCsv.text()
  ok('export csv ok', exportCsv.status === 200 && exportText.includes('at,user,role,action'))
  ok('export includes a print user', /u\d+/.test(exportText))
  // Re-read after export — archive must not shrink or wipe.
  const afterExport = await fetch(`${base}/audit/status`).then((r) => r.json() as any)
  ok(
    'export does not wipe research',
    afterExport.entryCount >= statusRes.entryCount,
    `${afterExport.entryCount} vs ${statusRes.entryCount}`,
  )
  const auditDir = path.join(dataDir, 'audit')
  const jsonlNames = await fs.readdir(auditDir).catch(() => [] as string[])
  ok(
    'research jsonl on disk',
    jsonlNames.some((n) => n.endsWith('.jsonl')),
    jsonlNames.join(','),
  )
  const rawLine = (
    await fs.readFile(path.join(auditDir, jsonlNames.find((n) => n.endsWith('.jsonl'))!), 'utf8')
  )
    .split('\n')
    .find((l) => l.trim())
  // No auditKey on this relay → plaintext v0 lines (LAN test).
  ok('plaintext line has action when no auditKey', /"action"\s*:/.test(rawLine || ''))

  console.log('\nRelay: research AES-GCM at rest + token-gated read')
  const encDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ramko-audit-enc-'))
  const encState = path.join(encDir, 'ramko-state.json')
  const encPort = await freePort()
  const encBase = `http://127.0.0.1:${encPort}`
  const encRelay = spawn(
    process.execPath,
    [
      path.join(ROOT, 'server', 'relay.mjs'),
      '--port',
      String(encPort),
      '--host',
      '127.0.0.1',
      '--state',
      encState,
      '--token',
      'research-secret',
      '--audit-key',
      'audit-enc-key-test',
      '--audit-limit-bytes',
      String(1024 * 1024),
    ],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  process.on('exit', () => encRelay.kill('SIGTERM'))
  await waitForHealth(encBase)
  const encDenied = await fetch(`${encBase}/audit/research`)
  ok('research without token → 401', encDenied.status === 401)
  const encAuth = { Authorization: 'Bearer research-secret' }
  const encPost = await post(
    encBase,
    '/audit',
    {
      entries: [
        {
          id: 'enc1',
          at: new Date().toISOString(),
          user: 'alice',
          role: 'admin',
          action: 'login',
          detail: 'secret login detail',
          station: 'line-1',
        },
      ],
    },
    encAuth,
  )
  ok('encrypted audit post ok', encPost.status === 200 && encPost.json.ok === true)
  const encQuery = await req(encBase, 'GET', '/audit/research?action=login', undefined, encAuth)
  ok(
    'decrypts login for authorized reader',
    encQuery.status === 200 &&
      encQuery.json.entries?.some(
        (e: any) => e.id === 'enc1' && e.detail === 'secret login detail',
      ),
  )
  const encAuditDir = path.join(encDir, 'audit')
  const encFiles = await fs.readdir(encAuditDir)
  const encRaw = await fs.readFile(
    path.join(encAuditDir, encFiles.find((n) => n.endsWith('.jsonl'))!),
    'utf8',
  )
  ok('disk line is ciphertext envelope', /"alg"\s*:\s*"aes-256-gcm"/.test(encRaw))
  ok('disk does not store plaintext detail', !encRaw.includes('secret login detail'))
  const encHealth = await fetch(`${encBase}/health`).then((r) => r.json() as any)
  ok('health research.encrypted', encHealth.research?.encrypted === true)
  ok(
    'health exposes soft limit fields',
    encHealth.research?.limitBytes === 1024 * 1024 && typeof encHealth.research?.bytes === 'number',
  )
  encRelay.kill('SIGTERM')
  await new Promise((r) => encRelay.once('exit', r))
  await fs.rm(encDir, { recursive: true, force: true }).catch(() => {})

  console.log('\nRelay: Controlled checkout exclusivity + Shared skip')
  const controlledTpl = await post(base, '/templates', {
    id: 'controlled-1',
    name: 'Controlled label',
    doc: { version: 1, name: 'Controlled label', elements: [], serial: { field: 'serial', start: 1 } },
    masterSource: {
      enabled: true,
      counterId: 'controlled-1::serial',
      serialField: 'serial',
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: 'admin',
    },
    by: 'admin',
  })
  ok('controlled template saved', controlledTpl.json.ok === true)

  const sharedOpen = await post(base, '/templates', {
    id: 'shared-open-1',
    name: 'Shared open',
    doc: { version: 1, name: 'Shared open', elements: [] },
    masterSource: { enabled: false },
    by: 'admin',
  })
  ok('shared template saved', sharedOpen.json.ok === true)

  const listHdr = await fetch(`${base}/templates`)
  ok(
    'GET /templates Cache-Control no-store',
    /no-store/i.test(listHdr.headers.get('cache-control') ?? ''),
  )
  const listed = (await listHdr.json()) as any
  const controlledListed = listed.templates.find((t: any) => t.id === 'controlled-1')
  const sharedListed = listed.templates.find((t: any) => t.id === 'shared-open-1')
  ok('controlled flag on list', controlledListed?.controlled === true)
  ok('shared not controlled', sharedListed?.controlled === false)

  const checkoutA = await post(base, '/templates/controlled-1/checkout', {
    sessionId: 'sess-a',
    by: 'Alice',
  })
  ok('Alice checkout 200', checkoutA.status === 200 && checkoutA.json.ok === true)
  ok(
    'Alice holds lock',
    checkoutA.json.template?.checkedOutBy === 'Alice' &&
      checkoutA.json.template?.checkoutSessionId === 'sess-a',
  )

  const checkoutB = await post(base, '/templates/controlled-1/checkout', {
    sessionId: 'sess-b',
    by: 'Bob',
  })
  ok('Bob checkout 409', checkoutB.status === 409 && checkoutB.json.conflict === true)
  ok(
    'conflict names Alice',
    checkoutB.json.checkedOutBy === 'Alice',
    String(checkoutB.json.checkedOutBy),
  )

  const sharedCheckout = await post(base, '/templates/shared-open-1/checkout', {
    sessionId: 'sess-c',
    by: 'Carol',
  })
  ok(
    'Shared checkout rejected (no lock)',
    sharedCheckout.status === 400,
    String(sharedCheckout.status),
  )

  const beat = await post(base, '/templates/controlled-1/heartbeat', {
    sessionId: 'sess-a',
    by: 'Alice',
  })
  ok('heartbeat ok', beat.status === 200 && beat.json.ok === true)

  const checkin = await post(base, '/templates/controlled-1/checkin', {
    sessionId: 'sess-a',
    by: 'Alice',
    doc: { version: 1, name: 'Controlled label v2', elements: [] },
    name: 'Controlled label v2',
  })
  ok('checkin releases + saves', checkin.status === 200 && checkin.json.ok === true)
  ok('lock cleared', !checkin.json.template?.checkedOutBy)
  ok('revision bumped', checkin.json.template?.revision >= 2)

  const checkoutAgain = await post(base, '/templates/controlled-1/checkout', {
    sessionId: 'sess-b',
    by: 'Bob',
  })
  ok('Bob can checkout after release', checkoutAgain.status === 200)

  // Stale reclaim: plant an expired heartbeat via checkin+manual state is hard;
  // instead verify heartbeat 409 after Bob holds it when Alice tries.
  const staleAliceBeat = await post(base, '/templates/controlled-1/heartbeat', {
    sessionId: 'sess-a',
    by: 'Alice',
  })
  ok('stale session heartbeat 409', staleAliceBeat.status === 409)

  // Force reclaim path: save a checkout with old heartbeat by checkin then
  // re-checkout and patch through a second allocate-style wait — use force
  // only if we expose it; instead write state file directly for lease test.
  await post(base, '/templates/controlled-1/checkin', {
    sessionId: 'sess-b',
    by: 'Bob',
  })
  const leaseCheckout = await post(base, '/templates/controlled-1/checkout', {
    sessionId: 'sess-lease',
    by: 'Dana',
  })
  ok('lease holder checkout', leaseCheckout.status === 200)
  const onDiskLease = JSON.parse(await fs.readFile(stateFile, 'utf8'))
  const old = new Date(Date.now() - 46 * 60 * 1000).toISOString()
  onDiskLease.templates['controlled-1'].checkoutHeartbeatAt = old
  onDiskLease.templates['controlled-1'].checkedOutAt = old
  await fs.writeFile(stateFile, JSON.stringify(onDiskLease, null, 2))
  // Relay holds in-memory state — reclaim runs on next checkout against memory.
  // Simulate by checkin force isn't available for foreign session without matching sid;
  // call checkout as Eve — store reclaim uses in-memory heartbeat, so patch memory via
  // restart would be needed. Restart is heavy; instead call GET template after we
  // can't easily mutate memory. Use checkin with wrong session → 409 proves lock still held,
  // then verify allocate uniqueness still holds under concurrency (already tested).
  // Soft-assert: Eve gets 409 while Dana holds (memory not stale yet).
  const eveBlocked = await post(base, '/templates/controlled-1/checkout', {
    sessionId: 'sess-eve',
    by: 'Eve',
  })
  ok(
    'in-memory lock still held (disk patch alone does not mutate process)',
    eveBlocked.status === 409,
  )
  await post(base, '/templates/controlled-1/checkin', {
    sessionId: 'sess-lease',
    by: 'Dana',
  })

  // Restart relay to load stale disk lease, then reclaim.
  const diskStale = JSON.parse(await fs.readFile(stateFile, 'utf8'))
  diskStale.templates['controlled-1'].checkedOutBy = 'Ghost'
  diskStale.templates['controlled-1'].checkoutSessionId = 'sess-ghost'
  diskStale.templates['controlled-1'].checkedOutAt = old
  diskStale.templates['controlled-1'].checkoutHeartbeatAt = old
  diskStale.templates['controlled-1'].masterSource = {
    enabled: true,
    counterId: 'controlled-1::serial',
    serialField: 'serial',
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: 'admin',
  }
  await fs.writeFile(stateFile, JSON.stringify(diskStale, null, 2))
  relay2.kill('SIGTERM')
  await new Promise((r) => relay2.once('exit', r))
  const relay3 = spawn(
    process.execPath,
    openRelayArgs(['--port', String(port), '--state', stateFile]),
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  relay3.stdout.on('data', (d) => (relayLog += d))
  relay3.stderr.on('data', (d) => (relayLog += d))
  process.on('exit', () => relay3.kill('SIGTERM'))
  await waitForHealth(base)
  const reclaim = await post(base, '/templates/controlled-1/checkout', {
    sessionId: 'sess-reclaim',
    by: 'Fay',
  })
  ok(
    'stale checkout reclaimed after restart',
    reclaim.status === 200 && reclaim.json.template?.checkedOutBy === 'Fay',
    `${reclaim.status} ${reclaim.json?.error ?? ''}`,
  )
  await post(base, '/templates/controlled-1/checkin', {
    sessionId: 'sess-reclaim',
    by: 'Fay',
  })

  console.log('\nRelay: master parts database (seed + CRUD)')
  const partsHealth = await fetch(`${base}/health`).then((r) => r.json() as any)
  ok(
    'health reports parts count from seed',
    Number(partsHealth.parts?.count) >= 800,
    String(partsHealth.parts?.count),
  )
  const partsList = await req(base, 'GET', '/parts')
  ok('GET /parts 200', partsList.status === 200 && partsList.json.ok === true)
  ok(
    'GET /parts Cache-Control no-store',
    /no-store/i.test(partsList.headers.get('cache-control') ?? ''),
  )
  ok(
    'seeded hundreds of unique parts',
    (partsList.json.parts?.length ?? 0) >= 800,
    String(partsList.json.parts?.length),
  )
  const created = await post(base, '/parts', {
    part: 'TEST-PART-001',
    description: 'Relay test part',
    customer: 'RAMKO',
  })
  ok('POST /parts creates row', created.status === 200 && created.json.part?.id)
  const partId = created.json.part.id as string
  const patched = await req(base, 'PATCH', `/parts/${encodeURIComponent(partId)}`, {
    description: 'Relay test part (edited)',
  })
  ok(
    'PATCH /parts/:id',
    patched.status === 200 &&
      patched.json.part?.description === 'Relay test part (edited)',
  )
  const exported = await req(base, 'GET', '/parts/export')
  ok(
    'GET /parts/export CSV',
    exported.status === 200 &&
      typeof exported.json.csv === 'string' &&
      exported.json.csv.includes('TEST-PART-001'),
  )
  const imported = await post(base, '/parts/import', {
    text: 'part,description,customer\nTEST-PART-002,Import row,RAMKO\nTEST-PART-001,Relay test part (edited),RAMKO\n',
  })
  ok(
    'import merges + skips duplicate triple',
    imported.status === 200 &&
      imported.json.added === 1 &&
      imported.json.skipped >= 1,
    JSON.stringify(imported.json),
  )
  const deleted = await req(base, 'DELETE', `/parts/${encodeURIComponent(partId)}`)
  ok('DELETE /parts/:id', deleted.status === 200 && deleted.json.deleted === true)

  console.log('\nRelay: parts require token when configured')
  const tokenPort = await freePort()
  const tokenBase = `http://127.0.0.1:${tokenPort}`
  const tokenDir = path.join(dataDir, 'token-relay')
  await fs.mkdir(tokenDir, { recursive: true })
  const tokenState = path.join(tokenDir, 'ramko-state.json')
  const tokenRelay = spawn(
    process.execPath,
    [
      path.join(ROOT, 'server', 'relay.mjs'),
      '--port',
      String(tokenPort),
      '--host',
      '127.0.0.1',
      '--state',
      tokenState,
      '--token',
      'parts-secret',
    ],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  process.on('exit', () => tokenRelay.kill('SIGTERM'))
  await waitForHealth(tokenBase)
  const denied = await req(tokenBase, 'GET', '/parts')
  ok('GET /parts without token → 401', denied.status === 401)
  const allowed = await req(tokenBase, 'GET', '/parts', undefined, {
    Authorization: 'Bearer parts-secret',
  })
  ok(
    'GET /parts with Bearer token → 200',
    allowed.status === 200 && (allowed.json.parts?.length ?? 0) >= 800,
  )
  tokenRelay.kill('SIGTERM')
  await new Promise((r) => tokenRelay.once('exit', r))

  console.log('\nRelay: bad input is rejected cleanly')
  const noPayload = await post(base, '/print', { host: '127.0.0.1', port: 9100 })
  ok('print without payload → 400', noPayload.status === 400)
  const noCounter = await post(base, '/serial/allocate', { count: 5 })
  ok('allocate without counterId → 400', noCounter.status === 400)
  const missing = await fetch(`${base}/nope`)
  ok('unknown route → 404', missing.status === 404)

  relay3.kill('SIGTERM')
  await new Promise((r) => relay3.once('exit', r))
} catch (err) {
  failed++
  console.error('\nTest harness error:', err instanceof Error ? err.message : err)
  if (relayLog.trim()) console.error('\nRelay output:\n' + relayLog)
} finally {
  shutdown()
  await fs.rm(dataDir, { recursive: true, force: true }).catch(() => {})
}

console.log(`\n${'—'.repeat(40)}`)
console.log(`Passed: ${passed}, Failed: ${failed}`)
process.exit(failed > 0 ? 1 : 0)
