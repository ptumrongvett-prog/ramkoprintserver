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

export const THERMAL_PRINTERS: ThermalPrinterProfile[] = [
  // Zebra — most common mid-market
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
  return localStorage.getItem(SELECTED_KEY) || 'zebra-zd421'
}

export function setSelectedPrinterId(id: string) {
  localStorage.setItem(SELECTED_KEY, id)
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
