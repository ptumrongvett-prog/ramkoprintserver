/**
 * Configurable serialization-rule engine tests (15 required scenarios).
 * Uses in-memory repository with mutex = MSSQL UPDLOCK/HOLDLOCK semantics.
 *
 *   npm run test:serialization
 */
import {
  allocateAndGenerateLabelCode,
  MemorySerializationRepository,
  SerializationError,
  seedLabelTypeA,
  seedLabelTypeB,
  seedLabelTypeOverflow,
  seedLabelTypePerLot,
  seedLabelTypePerPart,
} from '../server/serialization/index.ts'

let passed = 0
let failed = 0

function ok(name: string) {
  passed++
  console.log(`PASS  ${name}`)
}

function fail(name: string, err: unknown) {
  failed++
  console.error(`FAIL  ${name}`)
  console.error(err)
}

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn()
    ok(name)
  } catch (e) {
    fail(name, e)
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function day(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
}

// ---------------------------------------------------------------------------
await test('1. Two requests same Label Type + ScopeKey get distinct sequences', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  const now = day(2026, 8, 3) // JDAY 215
  // Part ends with 4825 → PART_CODE_LAST4 → "4825" (matches design example PPPPJJJSSS)
  const part = '10384825'
  const a = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_A',
    sourceFields: { partNumber: part },
    now,
  })
  const b = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_A',
    sourceFields: { partNumber: part },
    now,
  })
  assert(a.sequenceValue === 1 && b.sequenceValue === 2, 'seq 1 then 2')
  assert(a.generatedCode === '4825215001', `got ${a.generatedCode}`)
  assert(b.generatedCode === '4825215002', `got ${b.generatedCode}`)
  assert(a.scopeKey === b.scopeKey, 'same scope')
})

await test('2. Two different Part Numbers same Label Type → independent sequences', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  const now = day(2026, 8, 3)
  const a = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_A',
    sourceFields: { partNumber: '10384825' },
    now,
  })
  const b = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_A',
    sourceFields: { partNumber: '10999999' },
    now,
  })
  assert(a.sequenceValue === 1 && b.sequenceValue === 1, 'each part starts at 1')
  assert(a.scopeKey !== b.scopeKey, 'scopes differ by part')
  assert(a.generatedCode.startsWith('4825'), a.generatedCode)
  assert(b.generatedCode.startsWith('9999'), b.generatedCode)
})

await test('3. Two Label Types with different sequence rules', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  seedLabelTypeB(repo)
  const now = day(2026, 8, 3)
  const a = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_A',
    sourceFields: { partNumber: '10384825' },
    now,
  })
  const b = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_B',
    sourceFields: {},
    now,
  })
  assert(a.generatedCode.length === 10, 'A length 10')
  assert(b.generatedCode.length === 8, 'B length 8')
  assert(b.generatedCode === '26215001', `B got ${b.generatedCode}`)
})

await test('4. Daily reset — new Julian day gets sequence 1 again', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeB(repo)
  const d1 = day(2026, 8, 3)
  const d2 = day(2026, 8, 4)
  const a = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_B',
    sourceFields: {},
    now: d1,
  })
  const b = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_B',
    sourceFields: {},
    now: d1,
  })
  const c = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_B',
    sourceFields: {},
    now: d2,
  })
  assert(a.sequenceValue === 1 && b.sequenceValue === 2, 'same day increments')
  assert(c.sequenceValue === 1, 'new day resets')
  assert(a.scopeKey !== c.scopeKey, 'scope includes day')
})

await test('5. Per-Part reset', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypePerPart(repo)
  const a = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_PER_PART',
    sourceFields: { partNumber: 'AAAA' },
  })
  const b = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_PER_PART',
    sourceFields: { partNumber: 'AAAA' },
  })
  const c = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_PER_PART',
    sourceFields: { partNumber: 'BBBB' },
  })
  assert(a.sequenceValue === 1 && b.sequenceValue === 2, 'same part')
  assert(c.sequenceValue === 1, 'other part resets')
  assert(a.generatedCode.startsWith('AAAA') && c.generatedCode.startsWith('BBBB'), 'part in code')
})

await test('6. Per-Lot reset', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypePerLot(repo)
  const a = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_PER_LOT',
    sourceFields: { lot: 'LOT1' },
  })
  const b = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_PER_LOT',
    sourceFields: { lot: 'LOT2' },
  })
  assert(a.sequenceValue === 1 && b.sequenceValue === 1, 'lots independent')
  assert(a.scopeKey !== b.scopeKey, 'scope by lot')
  assert(a.generatedCode !== b.generatedCode, 'lot embedded in code')
})

await test('7. Julian day changes alter code + scope (Label A)', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  const a = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_A',
    sourceFields: { partNumber: '10384825' },
    now: day(2026, 8, 3), // 215
  })
  const b = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_A',
    sourceFields: { partNumber: '10384825' },
    now: day(2026, 8, 4), // 216
  })
  assert(a.generatedCode === '4825215001', a.generatedCode)
  assert(b.generatedCode === '4825216001', b.generatedCode)
  assert(a.components.julianDay === 215 && b.components.julianDay === 216, 'jday')
})

await test('8. Year boundary changes YEARLY/DAILY scopes', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeB(repo)
  const a = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_B',
    sourceFields: {},
    now: day(2026, 12, 31),
  })
  const b = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_B',
    sourceFields: {},
    now: day(2027, 1, 1),
  })
  assert(a.generatedCode.startsWith('26'), a.generatedCode)
  assert(b.generatedCode.startsWith('27'), b.generatedCode)
  assert(a.sequenceValue === 1 && b.sequenceValue === 1, 'new year day scope')
  assert(a.generatedCode !== b.generatedCode, 'codes differ across year')
})

await test('9. Sequence padding', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  const a = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_A',
    sourceFields: { partNumber: '10384825' },
    now: day(2026, 8, 3),
  })
  assert(a.components.formattedSequence === '001', a.components.formattedSequence)
  assert(a.rowData.generatedCode === a.generatedCode, 'rowData stamp')
})

await test('10. Sequence overflow blocks (no silent wrap)', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeOverflow(repo)
  for (let i = 1; i <= 9; i++) {
    await allocateAndGenerateLabelCode(repo, {
      labelTypeCode: 'LABEL_OVERFLOW',
      sourceFields: {},
    })
  }
  let blocked = false
  try {
    await allocateAndGenerateLabelCode(repo, {
      labelTypeCode: 'LABEL_OVERFLOW',
      sourceFields: {},
    })
  } catch (e) {
    blocked = e instanceof SerializationError && e.code === 'SEQUENCE_OVERFLOW'
  }
  assert(blocked, 'expected SEQUENCE_OVERFLOW')
})

await test('11. Invalid Part Number transformation', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  let hit = false
  try {
    await allocateAndGenerateLabelCode(repo, {
      labelTypeCode: 'LABEL_A',
      sourceFields: { partNumber: '12' }, // < 4 alphanumerics
      now: day(2026, 8, 3),
    })
  } catch (e) {
    hit = e instanceof SerializationError && e.code === 'INVALID_PART_TRANSFORM'
  }
  assert(hit, 'expected INVALID_PART_TRANSFORM')
})

await test('12. Missing source fields', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  let hit = false
  try {
    await allocateAndGenerateLabelCode(repo, {
      labelTypeCode: 'LABEL_A',
      sourceFields: {},
      now: day(2026, 8, 3),
    })
  } catch (e) {
    hit = e instanceof SerializationError && e.code === 'MISSING_SOURCE_FIELD'
  }
  assert(hit, 'expected MISSING_SOURCE_FIELD')
})

await test('13. Duplicate final-code database rejection', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  const now = day(2026, 8, 3)
  const first = await allocateAndGenerateLabelCode(repo, {
    labelTypeCode: 'LABEL_A',
    sourceFields: { partNumber: '10384825' },
    now,
  })
  // Force-collide by pre-inserting the next natural code into uniqueness set
  repo.generatedGlobal.add('4825215002')
  let hit = false
  try {
    await allocateAndGenerateLabelCode(repo, {
      labelTypeCode: 'LABEL_A',
      sourceFields: { partNumber: '10384825' },
      now,
    })
  } catch (e) {
    hit =
      e instanceof SerializationError && e.code === 'DUPLICATE_GENERATED_CODE'
  }
  assert(hit, 'expected DUPLICATE_GENERATED_CODE')
  assert(first.generatedCode === '4825215001', first.generatedCode)
})

await test('14. 100 parallel allocations same scope — no duplicates', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  const now = day(2026, 8, 3)
  const results = await Promise.all(
    Array.from({ length: 100 }, () =>
      allocateAndGenerateLabelCode(repo, {
        labelTypeCode: 'LABEL_A',
        sourceFields: { partNumber: '10384825' },
        now,
      }),
    ),
  )
  const codes = results.map((r) => r.generatedCode)
  assert(new Set(codes).size === 100, 'duplicate codes in parallel same scope')
  const seqs = results.map((r) => r.sequenceValue).sort((a, b) => a - b)
  assert(seqs[0] === 1 && seqs[99] === 100, `seq range ${seqs[0]}..${seqs[99]}`)
})

await test('15. 100 parallel allocations across multiple label types', async () => {
  const repo = new MemorySerializationRepository()
  seedLabelTypeA(repo)
  seedLabelTypeB(repo)
  const now = day(2026, 8, 3)
  const jobs = Array.from({ length: 100 }, (_, i) =>
    i % 2 === 0
      ? allocateAndGenerateLabelCode(repo, {
          labelTypeCode: 'LABEL_A',
          sourceFields: { partNumber: '10384825' },
          now,
        })
      : allocateAndGenerateLabelCode(repo, {
          labelTypeCode: 'LABEL_B',
          sourceFields: {},
          now,
        }),
  )
  const results = await Promise.all(jobs)
  const codes = results.map((r) => r.generatedCode)
  assert(new Set(codes).size === 100, 'cross-type duplicates')
  const aCount = results.filter((r) => r.components.labelTypeCode === 'LABEL_A').length
  const bCount = results.filter((r) => r.components.labelTypeCode === 'LABEL_B').length
  assert(aCount === 50 && bCount === 50, `A=${aCount} B=${bCount}`)
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
