/**
 * Popular thermal printer catalog.
 * Ramko does NOT ship Seagull-style binary drivers — we emit ZPL / TSPL / EPL
 * and send raw over TCP :9100, USB serial, or Browser Print.
 */

import type { PrinterLanguage } from './printerProfile'

export type ThermalPrinterProfile = {
  id: string
  brand: string
  model: string
  language: PrinterLanguage | 'epl' | 'zpl-or-epl'
  dpi: 203 | 300 | 600
  /** Typical raw port */
  port: number
  connection: ('network' | 'usb-serial' | 'browser-print')[]
  notes: string
  popular?: boolean
  /** Optional official driver / support URL */
  driverUrl?: string
  /** User-added (localStorage) */
  custom?: boolean
}

/** Shipped default — ZT510 industrial (ZPL, :9100). */
export const DEFAULT_PRINTER_ID = 'zebra-zt510'

/** Previous shipped default — soft auto-detect may migrate away from this. */
const LEGACY_DEFAULT_PRINTER_ID = 'zebra-zd421'

export const THERMAL_PRINTERS: ThermalPrinterProfile[] = [
  // Zebra — ZT510 first-class (common industrial unit for this shop)
  {
    id: 'zebra-zt510',
    brand: 'Zebra',
    model: 'ZT510',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes:
      'Industrial; ZPL II; 203 DPI standard (300 optional); raw :9100; typical 4″ stock',
    popular: true,
    driverUrl:
      'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt510.html',
  },
  {
    id: 'zebra-zt510-300',
    brand: 'Zebra',
    model: 'ZT510 (300 DPI)',
    language: 'zpl',
    dpi: 300,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'ZT510 with optional 300 DPI printhead; ZPL II; raw :9100',
    popular: true,
    driverUrl:
      'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt510.html',
  },
  {
    id: 'zebra-zd421',
    brand: 'Zebra',
    model: 'ZD421',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial', 'browser-print'],
    notes: 'Desktop; ZPL II; Browser Print supported',
    popular: true,
  },
  {
    id: 'zebra-zd620',
    brand: 'Zebra',
    model: 'ZD620',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial', 'browser-print'],
    notes: 'Desktop workhorse',
    popular: true,
  },
  {
    id: 'zebra-zt231',
    brand: 'Zebra',
    model: 'ZT231',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'Industrial midrange',
    popular: true,
  },
  {
    id: 'zebra-zt411',
    brand: 'Zebra',
    model: 'ZT411',
    language: 'zpl',
    dpi: 300,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'Industrial; often 300 DPI',
    popular: true,
  },
  {
    id: 'zebra-gk420d',
    brand: 'Zebra',
    model: 'GK420d',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial', 'browser-print'],
    notes: 'Legacy desktop (still everywhere)',
    popular: true,
  },
  {
    id: 'zebra-gc420t',
    brand: 'Zebra',
    model: 'GC420t',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['usb-serial', 'network'],
    notes: 'Legacy thermal transfer',
    popular: true,
  },
  {
    id: 'zebra-zq620',
    brand: 'Zebra',
    model: 'ZQ620',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'Mobile; often Bluetooth/Wi‑Fi',
    popular: true,
  },
  // TSC
  {
    id: 'tsc-te210',
    brand: 'TSC',
    model: 'TE210',
    language: 'tspl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'TSPL/EZPL; use TSPL language',
    popular: true,
  },
  {
    id: 'tsc-te200',
    brand: 'TSC',
    model: 'TE200',
    language: 'tspl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'Common desk unit',
    popular: true,
  },
  {
    id: 'tsc-ml240',
    brand: 'TSC',
    model: 'ML240',
    language: 'tspl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'Industrial',
    popular: true,
  },
  {
    id: 'tsc-ttp244',
    brand: 'TSC',
    model: 'TTP-244 Pro',
    language: 'tspl',
    dpi: 203,
    port: 9100,
    connection: ['usb-serial', 'network'],
    notes: 'Very common SMB',
    popular: true,
  },
  // Godex
  {
    id: 'godex-g500',
    brand: 'Godex',
    model: 'G500',
    language: 'tspl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'TSPL desktop',
    popular: true,
  },
  {
    id: 'godex-rt700i',
    brand: 'Godex',
    model: 'RT700i',
    language: 'tspl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'Industrial TSPL',
    popular: true,
  },
  {
    id: 'godex-zx1200i',
    brand: 'Godex',
    model: 'ZX1200i',
    language: 'tspl',
    dpi: 300,
    port: 9100,
    connection: ['network'],
    notes: 'High performance',
    popular: true,
  },
  // SATO
  {
    id: 'sato-cl4nx',
    brand: 'SATO',
    model: 'CL4NX',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'Use ZPL emulation mode',
    popular: true,
  },
  {
    id: 'sato-ct4lx',
    brand: 'SATO',
    model: 'CT4-LX',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'ZPL / SZPL — prefer ZPL mode',
    popular: true,
  },
  // Honeywell
  {
    id: 'honeywell-pc42t',
    brand: 'Honeywell',
    model: 'PC42t',
    language: 'zpl-or-epl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'Set printer to ZPL if possible; EPL legacy',
    popular: true,
  },
  {
    id: 'honeywell-pm42',
    brand: 'Honeywell',
    model: 'PM42',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network'],
    notes: 'Industrial ZPL',
    popular: true,
  },
  {
    id: 'honeywell-px4ie',
    brand: 'Honeywell',
    model: 'PX4ie',
    language: 'zpl',
    dpi: 300,
    port: 9100,
    connection: ['network'],
    notes: 'High-end industrial',
    popular: true,
  },
  // Citizen
  {
    id: 'citizen-cls621',
    brand: 'Citizen',
    model: 'CL-S621',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'ZPL emulation common',
    popular: true,
  },
  // Brother — often needs OS/PDF path
  {
    id: 'brother-td4550',
    brand: 'Brother',
    model: 'TD-4550DNWB',
    language: 'zpl',
    dpi: 300,
    port: 9100,
    connection: ['network'],
    notes: 'Prefer PDF/OS driver if raw ZPL fails',
    popular: true,
  },
  {
    id: 'brother-ql820',
    brand: 'Brother',
    model: 'QL-820NWB',
    language: 'zpl',
    dpi: 300,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'DK rolls; PDF export often easier',
    popular: false,
  },
  // Datamax-O’Neil
  {
    id: 'datamax-e4205',
    brand: 'Datamax',
    model: 'E-4205',
    language: 'zpl',
    dpi: 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: 'DPL native; many units accept ZPL',
    popular: false,
  },
]

const SELECTED_KEY = 'ramko-thermal-printer-id'
const CUSTOM_KEY = 'ramko-custom-printers-v1'

export function loadCustomPrinters(): ThermalPrinterProfile[] {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as ThermalPrinterProfile[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((p) => p && typeof p.id === 'string' && p.custom)
  } catch {
    return []
  }
}

function saveCustomPrinters(list: ThermalPrinterProfile[]) {
  localStorage.setItem(CUSTOM_KEY, JSON.stringify(list.slice(0, 80)))
}

/** Built-in catalog + user-added printers. */
export function allPrinters(): ThermalPrinterProfile[] {
  return [...loadCustomPrinters(), ...THERMAL_PRINTERS]
}

export function popularPrinters(): ThermalPrinterProfile[] {
  return allPrinters().filter((p) => p.popular || p.custom)
}

export function printersByBrand(): Record<string, ThermalPrinterProfile[]> {
  const map: Record<string, ThermalPrinterProfile[]> = {}
  for (const p of allPrinters()) {
    ;(map[p.brand] ??= []).push(p)
  }
  return map
}

export function findPrinter(id: string): ThermalPrinterProfile | undefined {
  return allPrinters().find((p) => p.id === id)
}

export function getSelectedPrinterId(): string {
  return localStorage.getItem(SELECTED_KEY) || DEFAULT_PRINTER_ID
}

export function setSelectedPrinterId(id: string) {
  localStorage.setItem(SELECTED_KEY, id)
}

function normalizePrinterToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

/**
 * Soft auto-select: only replace when the user never chose a model, still has
 * the legacy ZD421 default, or already matches the detected id.
 */
export function canSoftAutoSelectPrinter(detectedId: string): boolean {
  try {
    const stored = localStorage.getItem(SELECTED_KEY)
    if (stored == null) return true
    if (stored === detectedId) return true
    if (stored === LEGACY_DEFAULT_PRINTER_ID) return true
    return false
  } catch {
    return true
  }
}

/**
 * Map an OS queue / relay printer name → catalog profile.
 * Prefers longer model tokens; ZT510 + “300” → 300 DPI variant.
 */
export function matchCatalogPrinterFromName(
  name: string,
): ThermalPrinterProfile | undefined {
  const raw = name.trim()
  if (!raw) return undefined
  const compact = normalizePrinterToken(raw)

  // Explicit ZT510 (also catches “ZDesigner ZT510”, “Zebra ZT510”, etc.)
  if (/zt\s*510/i.test(raw) || compact.includes('zt510')) {
    if (/300\s*dpi|zt510[^a-z0-9]*300|300[^a-z0-9]*dpi/i.test(raw)) {
      return findPrinter('zebra-zt510-300') ?? findPrinter('zebra-zt510')
    }
    return findPrinter('zebra-zt510')
  }

  const builtins = THERMAL_PRINTERS.slice().sort(
    (a, b) =>
      normalizePrinterToken(b.model).length - normalizePrinterToken(a.model).length,
  )
  for (const p of builtins) {
    const key = normalizePrinterToken(p.model.replace(/\(.*?\)/g, ''))
    if (key.length < 4) continue
    if (compact.includes(key)) return p
  }
  return undefined
}

/** Prefer a ZT510 OS queue, then any Zebra / ZDesigner name. */
export function preferOsPrinterName(names: string[]): string | undefined {
  if (!names.length) return undefined
  // Match “ZT510”, “ZDesigner_ZT510”, “Zebra ZT510”, etc.
  const zt510 = names.find((n) => {
    const compact = normalizePrinterToken(n)
    return /zt\s*510/i.test(n) || compact.includes('zt510')
  })
  if (zt510) return zt510
  const zebra = names.find((n) => /zebra/i.test(n))
  if (zebra) return zebra
  return names.find((n) => /zdesigner|zd\d|zt\d|gk\d|gc\d/i.test(n))
}

/** Resolve a saved/typed name onto an OS queue (exact → case → punctuation). */
export function resolveOsPrinterName(
  requested: string,
  available: string[],
): string | undefined {
  const want = requested.trim()
  if (!want || !available.length) return undefined
  if (available.includes(want)) return want
  const ci = available.find((n) => n.toLowerCase() === want.toLowerCase())
  if (ci) return ci
  const wantTok = normalizePrinterToken(want)
  if (!wantTok) return undefined
  const exactTok = available.find((n) => normalizePrinterToken(n) === wantTok)
  if (exactTok) return exactTok
  return available.find((n) => normalizePrinterToken(n).includes(wantTok))
}

/** Prefer a relay printer whose name/id looks like ZT510. */
export function preferRelayPrinter<T extends { id: string; name: string; default?: boolean }>(
  printers: T[],
): T | undefined {
  if (!printers.length) return undefined
  const zt510 = printers.find(
    (p) => /zt\s*510/i.test(p.name) || /zt510/i.test(p.id),
  )
  if (zt510) return zt510
  return printers.find((p) => p.default) ?? printers[0]
}

export function addCustomPrinter(input: {
  brand: string
  model: string
  language: PrinterLanguage
  dpi?: 203 | 300 | 600
  driverUrl?: string
  notes?: string
}): ThermalPrinterProfile {
  const brand = input.brand.trim() || 'Custom'
  const model = input.model.trim() || 'Printer'
  const slug = `${brand}-${model}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const printer: ThermalPrinterProfile = {
    id: `custom-${slug}-${Date.now().toString(36)}`,
    brand,
    model,
    language: input.language,
    dpi: input.dpi ?? 203,
    port: 9100,
    connection: ['network', 'usb-serial'],
    notes: input.notes?.trim() || 'User-added printer',
    driverUrl: input.driverUrl?.trim() || undefined,
    popular: true,
    custom: true,
  }
  saveCustomPrinters([printer, ...loadCustomPrinters()])
  setSelectedPrinterId(printer.id)
  return printer
}

export function removeCustomPrinter(id: string) {
  saveCustomPrinters(loadCustomPrinters().filter((p) => p.id !== id))
}

/** Map catalog language → Ramko emitter language. */
export function emitterLanguage(
  lang: ThermalPrinterProfile['language'],
): PrinterLanguage {
  if (lang === 'tspl') return 'tspl'
  return 'zpl'
}
