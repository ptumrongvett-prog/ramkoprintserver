/**
 * Quick checks for YYDDD Julian + 06:00 day rollover.
 * Run: npx tsx scripts/test-julian.mts
 */
import {
  currentJulianYyDdd,
  formatDateTime,
  formatJulianYyDdd,
  labelCalendarDate,
  resolveDateTime,
} from '../src/lib/datetime.ts'

let failed = 0
function assert(cond: boolean, msg: string) {
  if (!cond) {
    failed++
    console.error('FAIL', msg)
  } else {
    console.log('ok ', msg)
  }
}

// 1 Jan 2026 → 26001
assert(
  formatJulianYyDdd(new Date(2026, 0, 1)) === '26001',
  '1 Jan 2026 → 26001',
)

// 31 Dec 2026 → 26365
assert(
  formatJulianYyDdd(new Date(2026, 11, 31)) === '26365',
  '31 Dec 2026 → 26365',
)

// Leap year: 31 Dec 2024 → 24366
assert(
  formatJulianYyDdd(new Date(2024, 11, 31)) === '24366',
  '31 Dec 2024 (leap) → 24366',
)

// Before 06:00 on Jan 2 → still Jan 1
{
  const at5 = new Date(2026, 0, 2, 5, 59, 0)
  const cal = labelCalendarDate(at5)
  assert(
    cal.getFullYear() === 2026 && cal.getMonth() === 0 && cal.getDate() === 1,
    '05:59 on Jan 2 → calendar Jan 1',
  )
  assert(currentJulianYyDdd(at5) === '26001', '05:59 Jan 2 → Julian 26001')
}

// At 06:00 on Jan 2 → Jan 2
{
  const at6 = new Date(2026, 0, 2, 6, 0, 0)
  assert(currentJulianYyDdd(at6) === '26002', '06:00 Jan 2 → Julian 26002')
}

assert(formatDateTime(new Date(2026, 0, 1), 'YYDDD') === '26001', 'format YYDDD')
assert(formatDateTime(new Date(2026, 0, 1), 'JULIAN') === '26001', 'format JULIAN')

assert(
  resolveDateTime(
    { type: 'datetime', format: 'YYDDD' } as never,
    {},
    new Date(2026, 0, 2, 5, 0, 0),
  ) === '26001',
  'resolveDateTime applies 06:00 rollover',
)

if (failed) {
  console.error(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nAll Julian checks passed')
