/**
 * Active employee roster from Ramko Emp Google Sheet.
 * Used at print time: employee ID → display name for the print log.
 *
 * Prefers the master relay (avoids Google CORS). Falls back to public CSV
 * when the relay is unreachable.
 *
 * Sheet (gid=0):
 * https://docs.google.com/spreadsheets/d/1VIT91GR5k56Emi4dKYZqLpjZYe7D6Q2oIyRrx_ZC_pA/
 */

import {
  isMasterBound,
  loadRelayConfig,
  localRelayUrl,
  LOCAL_RELAY_DIRECT_URL,
  resolveRelayUrlForPage,
  type RelayConfig,
} from './relay'

export const EMP_ROSTER_SPREADSHEET_ID =
  '1VIT91GR5k56Emi4dKYZqLpjZYe7D6Q2oIyRrx_ZC_pA'

export const EMP_ROSTER_SHEET_URL = `https://docs.google.com/spreadsheets/d/${EMP_ROSTER_SPREADSHEET_ID}/edit?gid=0#gid=0`

/** Public CSV export (no OAuth) — sheet must be viewable by link. */
const CSV_URL = `https://docs.google.com/spreadsheets/d/${EMP_ROSTER_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=0`

const CACHE_KEY = 'ramko-emp-roster-v1'
const CACHE_TTL_MS = 60 * 60 * 1000

export type EmployeeRecord = {
  employeeNumber: string
  firstName: string
  lastName: string
  /** "First Last" for print logs */
  displayName: string
  empKey: string
  department: string
  division: string
}

type CachedRoster = {
  at: number
  employees: EmployeeRecord[]
}

function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === ',') {
      out.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  out.push(cur)
  return out
}

function parseCsv(text: string): string[][] {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .map(parseCsvLine)
}

function headerIndex(headers: string[], ...names: string[]): number {
  const lower = headers.map((h) => h.trim().toLowerCase())
  for (const name of names) {
    const i = lower.indexOf(name.toLowerCase())
    if (i >= 0) return i
  }
  return -1
}

export function parseEmployeeRows(values: string[][]): EmployeeRecord[] {
  if (values.length < 2) return []
  const headers = values[0]!.map((h) => h.trim())
  const iNum = headerIndex(headers, 'employee_number', 'employee id', 'emp_id', 'id')
  const iFirst = headerIndex(headers, 'first_name', 'firstname', 'first')
  const iLast = headerIndex(headers, 'last_name', 'lastname', 'last')
  const iKey = headerIndex(headers, 'empkey', 'emp_key')
  const iDept = headerIndex(headers, 'department', 'dept')
  const iDiv = headerIndex(headers, 'division')
  if (iNum < 0 || iFirst < 0 || iLast < 0) return []

  const out: EmployeeRecord[] = []
  const seen = new Set<string>()
  for (let r = 1; r < values.length; r++) {
    const row = values[r]!
    const employeeNumber = String(row[iNum] ?? '').trim()
    if (!employeeNumber) continue
    const firstName = String(row[iFirst] ?? '').trim()
    const lastName = String(row[iLast] ?? '').trim()
    const displayName = [firstName, lastName].filter(Boolean).join(' ').trim()
    if (!displayName) continue
    const key = normalizeEmployeeId(employeeNumber)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      employeeNumber,
      firstName,
      lastName,
      displayName,
      empKey: iKey >= 0 ? String(row[iKey] ?? '').trim() : '',
      department: iDept >= 0 ? String(row[iDept] ?? '').trim() : '',
      division: iDiv >= 0 ? String(row[iDiv] ?? '').trim() : '',
    })
  }
  return out
}

/** Normalize for lookup: trim; also allow match without leading zeros. */
export function normalizeEmployeeId(raw: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase()
}

function loadCache(): CachedRoster | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CachedRoster
    if (!parsed?.employees || !Array.isArray(parsed.employees)) return null
    return parsed
  } catch {
    return null
  }
}

function saveCache(employees: EmployeeRecord[]) {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ at: Date.now(), employees } satisfies CachedRoster),
    )
  } catch {
    /* quota */
  }
}

export function getCachedEmployees(): EmployeeRecord[] {
  return loadCache()?.employees ?? []
}

function rosterBaseUrls(cfg: RelayConfig): string[] {
  const urls: string[] = []
  const push = (u: string) => {
    const n = u.trim().replace(/\/+$/, '')
    if (n && !urls.includes(n)) urls.push(n)
  }
  try {
    push(localRelayUrl())
  } catch {
    /* non-browser */
  }
  if (isMasterBound(cfg)) push(resolveRelayUrlForPage(cfg.url))
  push(LOCAL_RELAY_DIRECT_URL)
  return urls
}

async function fetchViaRelay(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<unknown | null> {
  const cfg = loadRelayConfig()
  const bases = rosterBaseUrls(cfg)
  if (!bases.length) return null

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Cache-Control': 'no-store',
  }
  if (init.body) headers['Content-Type'] = 'application/json'
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`

  for (const base of bases) {
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      init.timeoutMs ?? 15000,
    )
    try {
      const res = await fetch(`${base}${path}`, {
        ...init,
        cache: 'no-store',
        headers: {
          ...headers,
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: controller.signal,
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        employees?: EmployeeRecord[]
        employee?: EmployeeRecord
        id?: string
        name?: string
      } | null
      if (!res.ok) {
        if (res.status === 404 && json?.error) {
          throw new Error(json.error)
        }
        if (res.status === 400 && json?.error) {
          throw new Error(json.error)
        }
        continue
      }
      return json
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.startsWith('Unknown employee') ||
          err.message.startsWith('Enter your employee'))
      ) {
        throw err
      }
      continue
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}

async function fetchViaCsv(): Promise<EmployeeRecord[]> {
  const res = await fetch(`${CSV_URL}&_=${Date.now()}`, {
    cache: 'no-store',
  })
  if (!res.ok) {
    throw new Error(`Could not load employee list (HTTP ${res.status})`)
  }
  const text = await res.text()
  if (/accounts\.google\.com|Sign in/i.test(text) && !text.includes('employee_number')) {
    throw new Error(
      'Employee sheet is not public — share “Anyone with the link can view”, or ask IT.',
    )
  }
  const employees = parseEmployeeRows(parseCsv(text))
  if (!employees.length) {
    throw new Error('Employee sheet has no rows')
  }
  return employees
}

export async function fetchEmployeeRoster(opts?: {
  force?: boolean
}): Promise<EmployeeRecord[]> {
  const cached = loadCache()
  if (
    !opts?.force &&
    cached &&
    Date.now() - cached.at < CACHE_TTL_MS &&
    cached.employees.length
  ) {
    return cached.employees
  }

  const viaRelay = (await fetchViaRelay(
    opts?.force ? '/employees?force=1' : '/employees',
  )) as { employees?: EmployeeRecord[] } | null

  if (viaRelay?.employees?.length) {
    saveCache(viaRelay.employees)
    return viaRelay.employees
  }

  try {
    const employees = await fetchViaCsv()
    saveCache(employees)
    return employees
  } catch (err) {
    if (cached?.employees.length) return cached.employees
    throw err instanceof Error
      ? err
      : new Error('Could not load employee list')
  }
}

export function findEmployeeInList(
  employees: EmployeeRecord[],
  rawId: string,
): EmployeeRecord | null {
  const id = normalizeEmployeeId(rawId)
  if (!id) return null
  const idNoZero = id.replace(/^0+/, '') || id
  for (const emp of employees) {
    const num = normalizeEmployeeId(emp.employeeNumber)
    const key = normalizeEmployeeId(emp.empKey)
    if (num === id || key === id) return emp
    if (num.replace(/^0+/, '') === idNoZero) return emp
  }
  return null
}

/**
 * Resolve employee ID → record (refresh roster if needed).
 */
export async function lookupEmployee(
  rawId: string,
): Promise<EmployeeRecord> {
  const id = String(rawId ?? '').trim()
  if (!id) throw new Error('Enter your employee ID')

  // Prefer relay lookup (fresh sheet + no CORS).
  try {
    const viaRelay = (await fetchViaRelay('/employees/lookup', {
      method: 'POST',
      body: JSON.stringify({ id }),
    })) as {
      employee?: EmployeeRecord
      id?: string
      name?: string
    } | null
    if (viaRelay?.employee?.displayName) {
      return viaRelay.employee
    }
    if (viaRelay?.id && viaRelay.name) {
      return {
        employeeNumber: viaRelay.id,
        firstName: viaRelay.name,
        lastName: '',
        displayName: viaRelay.name,
        empKey: '',
        department: '',
        division: '',
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.startsWith('Unknown employee') ||
        err.message.startsWith('Enter your employee'))
    ) {
      throw err
    }
    /* fall through to local roster */
  }

  let employees = getCachedEmployees()
  let hit = findEmployeeInList(employees, id)
  if (hit) return hit

  employees = await fetchEmployeeRoster({ force: true })
  hit = findEmployeeInList(employees, id)
  if (hit) return hit

  throw new Error(`Unknown employee ID “${id}”`)
}

/** Warm the cache in the background (print panel mount). */
export function prefetchEmployeeRoster(): void {
  void fetchEmployeeRoster().catch(() => undefined)
}
