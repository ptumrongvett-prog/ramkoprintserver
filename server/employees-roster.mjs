/**
 * Active employee roster from Ramko Emp Google Sheet (public CSV).
 * Served by the relay so browsers avoid Google CORS.
 *
 * Sheet: https://docs.google.com/spreadsheets/d/1VIT91GR5k56Emi4dKYZqLpjZYe7D6Q2oIyRrx_ZC_pA/
 */

import { HttpError } from './store.mjs'

export const EMP_ROSTER_SPREADSHEET_ID =
  '1VIT91GR5k56Emi4dKYZqLpjZYe7D6Q2oIyRrx_ZC_pA'

const CSV_URL = `https://docs.google.com/spreadsheets/d/${EMP_ROSTER_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=0`

const CACHE_TTL_MS = 60 * 60 * 1000

/** @typedef {{ employeeNumber: string, firstName: string, lastName: string, displayName: string, empKey: string, department: string, division: string }} EmployeeRecord */

/** @type {{ at: number, employees: EmployeeRecord[] } | null} */
let cache = null

function parseCsvLine(line) {
  const out = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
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

function parseCsv(text) {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .map(parseCsvLine)
}

function headerIndex(headers, ...names) {
  const lower = headers.map((h) => h.trim().toLowerCase())
  for (const name of names) {
    const i = lower.indexOf(name.toLowerCase())
    if (i >= 0) return i
  }
  return -1
}

export function parseEmployeeRows(values) {
  if (values.length < 2) return []
  const headers = values[0].map((h) => h.trim())
  const iNum = headerIndex(
    headers,
    'employee_number',
    'employee id',
    'emp_id',
    'id',
  )
  const iFirst = headerIndex(headers, 'first_name', 'firstname', 'first')
  const iLast = headerIndex(headers, 'last_name', 'lastname', 'last')
  const iKey = headerIndex(headers, 'empkey', 'emp_key')
  const iDept = headerIndex(headers, 'department', 'dept')
  const iDiv = headerIndex(headers, 'division')
  if (iNum < 0 || iFirst < 0 || iLast < 0) return []

  const out = []
  const seen = new Set()
  for (let r = 1; r < values.length; r++) {
    const row = values[r]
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

export function normalizeEmployeeId(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase()
}

export function findEmployeeInList(employees, rawId) {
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

async function fetchCsvText() {
  const res = await fetch(`${CSV_URL}&_=${Date.now()}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) {
    throw new HttpError(502, `Could not load employee list (HTTP ${res.status})`)
  }
  const text = await res.text()
  if (
    /accounts\.google\.com|Sign in/i.test(text) &&
    !text.includes('employee_number')
  ) {
    throw new HttpError(
      502,
      'Employee sheet is not public — share “Anyone with the link can view”.',
    )
  }
  return text
}

/**
 * @param {{ force?: boolean }} [opts]
 */
export async function listEmployees(opts = {}) {
  if (
    !opts.force &&
    cache &&
    Date.now() - cache.at < CACHE_TTL_MS &&
    cache.employees.length
  ) {
    return {
      employees: cache.employees,
      count: cache.employees.length,
      cachedAt: cache.at,
      source: 'cache',
    }
  }

  try {
    const text = await fetchCsvText()
    const employees = parseEmployeeRows(parseCsv(text))
    if (!employees.length) {
      if (cache?.employees.length) {
        return {
          employees: cache.employees,
          count: cache.employees.length,
          cachedAt: cache.at,
          source: 'stale-cache',
        }
      }
      throw new HttpError(502, 'Employee sheet has no rows')
    }
    cache = { at: Date.now(), employees }
    return {
      employees,
      count: employees.length,
      cachedAt: cache.at,
      source: 'sheet',
    }
  } catch (err) {
    if (cache?.employees.length) {
      return {
        employees: cache.employees,
        count: cache.employees.length,
        cachedAt: cache.at,
        source: 'stale-cache',
      }
    }
    throw err
  }
}

/**
 * @param {string} rawId
 */
export async function lookupEmployee(rawId) {
  const id = String(rawId ?? '').trim()
  if (!id) throw new HttpError(400, 'Enter your employee ID')

  let result = await listEmployees()
  let hit = findEmployeeInList(result.employees, id)
  if (hit) return hit

  result = await listEmployees({ force: true })
  hit = findEmployeeInList(result.employees, id)
  if (hit) return hit

  throw new HttpError(404, `Unknown employee ID “${id}”`)
}
