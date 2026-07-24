/** GS1 Application Identifier toolkit — build / validate AI strings. */

export type Gs1AiDef = {
  ai: string
  name: string
  /** Fixed data length after AI (not counting AI digits). */
  fixedLen?: number
  /** Max length for variable AIs. */
  maxLen?: number
  /** GTIN-style check digit on the data portion. */
  checkDigit?: boolean
  hint?: string
}

export const GS1_AIS: Gs1AiDef[] = [
  {
    ai: '01',
    name: 'GTIN',
    fixedLen: 14,
    checkDigit: true,
    hint: '14 digits, last = check digit',
  },
  {
    ai: '10',
    name: 'Batch / Lot',
    maxLen: 20,
    hint: 'Variable, alphanumeric',
  },
  {
    ai: '11',
    name: 'Production date',
    fixedLen: 6,
    hint: 'YYMMDD',
  },
  {
    ai: '15',
    name: 'Best before',
    fixedLen: 6,
    hint: 'YYMMDD',
  },
  {
    ai: '17',
    name: 'Expiry',
    fixedLen: 6,
    hint: 'YYMMDD',
  },
  {
    ai: '21',
    name: 'Serial',
    maxLen: 20,
    hint: 'Variable, alphanumeric',
  },
  {
    ai: '30',
    name: 'Count of items',
    maxLen: 8,
    hint: 'Variable numeric',
  },
  {
    ai: '37',
    name: 'Count of trade items',
    maxLen: 8,
    hint: 'Variable numeric',
  },
]

export type Gs1Part = { ai: string; value: string }

/** Mod-10 check digit for GTIN / SSCC-style numeric strings (excluding check digit). */
export function gs1CheckDigit(bodyWithoutCheck: string): number {
  const digits = bodyWithoutCheck.replace(/\D/g, '')
  let sum = 0
  let mul = 3
  for (let i = digits.length - 1; i >= 0; i--) {
    sum += Number(digits[i]) * mul
    mul = mul === 3 ? 1 : 3
  }
  return (10 - (sum % 10)) % 10
}

/** Pad GTIN to 14 digits and set/fix check digit. */
export function normalizeGtin14(raw: string): {
  gtin: string
  ok: boolean
  message?: string
} {
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 8 || digits.length > 14) {
    return {
      gtin: digits,
      ok: false,
      message: 'GTIN must be 8–14 digits',
    }
  }
  const padded = digits.padStart(14, '0')
  const body = padded.slice(0, 13)
  const expected = gs1CheckDigit(body)
  const actual = Number(padded[13])
  if (digits.length === 14 && actual !== expected) {
    return {
      gtin: body + String(expected),
      ok: false,
      message: `Check digit ${actual} ≠ expected ${expected} — corrected`,
    }
  }
  return { gtin: body + String(expected), ok: true }
}

export function findAi(ai: string): Gs1AiDef | undefined {
  return GS1_AIS.find((a) => a.ai === ai)
}

/** Build human-readable GS1 string: (01)…(17)…(10)…(21)… */
export function buildGs1String(parts: Gs1Part[]): {
  text: string
  errors: string[]
} {
  const errors: string[] = []
  const chunks: string[] = []

  for (const part of parts) {
    const def = findAi(part.ai)
    let value = part.value.trim()
    if (!value) continue
    if (!def) {
      errors.push(`Unknown AI (${part.ai})`)
      continue
    }

    if (def.checkDigit && def.ai === '01') {
      const n = normalizeGtin14(value)
      value = n.gtin
      if (!n.ok && n.message) errors.push(`AI 01: ${n.message}`)
    }

    if (def.fixedLen != null && value.length !== def.fixedLen) {
      errors.push(
        `AI ${def.ai} (${def.name}): need ${def.fixedLen} chars, got ${value.length}`,
      )
    }
    if (def.maxLen != null && value.length > def.maxLen) {
      errors.push(
        `AI ${def.ai} (${def.name}): max ${def.maxLen} chars, got ${value.length}`,
      )
    }

    chunks.push(`(${def.ai})${value}`)
  }

  return { text: chunks.join(''), errors }
}

export type ParsedAi = { ai: string; value: string; def?: Gs1AiDef }

/** Parse "(01)…(17)…" or raw concatenated with known fixed AIs. */
export function parseGs1String(input: string): {
  parts: ParsedAi[]
  errors: string[]
} {
  const errors: string[] = []
  const parts: ParsedAi[] = []
  const paren = /\((\d{2,4})\)([^\()]*)/g
  let m: RegExpExecArray | null
  const trimmed = input.trim()

  if (trimmed.includes('(')) {
    while ((m = paren.exec(trimmed))) {
      const ai = m[1]
      const value = m[2]
      const def = findAi(ai)
      parts.push({ ai, value, def })
      if (!def) errors.push(`Unknown AI (${ai})`)
    }
    if (!parts.length) errors.push('No (AI)value pairs found')
  } else {
    errors.push('Use (AI)value form, e.g. (01)00012345678905(17)261231')
  }

  // Validate each known part
  for (const p of parts) {
    if (!p.def) continue
    if (p.def.checkDigit && p.def.ai === '01') {
      const n = normalizeGtin14(p.value)
      if (!n.ok) errors.push(`AI 01: ${n.message}`)
    } else if (p.def.fixedLen != null && p.value.length !== p.def.fixedLen) {
      errors.push(
        `AI ${p.ai}: expected ${p.def.fixedLen} chars, got ${p.value.length}`,
      )
    } else if (p.def.maxLen != null && p.value.length > p.def.maxLen) {
      errors.push(`AI ${p.ai}: exceeds max ${p.def.maxLen}`)
    }
  }

  return { parts, errors }
}

export function validateGs1String(input: string): {
  ok: boolean
  errors: string[]
  parts: ParsedAi[]
} {
  const { parts, errors } = parseGs1String(input)
  return { ok: errors.length === 0 && parts.length > 0, errors, parts }
}
