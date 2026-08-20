import { isTauri } from './print'

export type PrinterLanguage = 'zpl' | 'tspl'

export type PrinterConnection =
  | 'auto'
  | 'network'
  | 'os-driver'
  | 'usb-serial'
  | 'browser-print'

const LANG_KEY = 'ramko-printer-lang'
const CONN_KEY = 'ramko-printer-connection'
const BAUD_KEY = 'ramko-serial-baud'
const OS_PRINTER_KEY = 'ramko-os-printer-name'
const ACROSS_KEY = 'ramko-labels-across'
const COLUMN_GAP_KEY = 'ramko-column-gap-mm'
const PRINT_SCALE_KEY = 'ramko-print-scale-pct'
const PRINT_ROTATE_KEY = 'ramko-print-rotate-deg'

export type PrintRotateDeg = 0 | 90 | 180 | 270

/** How many labels sit side-by-side across the printhead (1–4). */
export function getLabelsAcross(): number {
  const n = Number(localStorage.getItem(ACROSS_KEY))
  if (Number.isInteger(n) && n >= 1 && n <= 4) return n
  return 1
}

export function setLabelsAcross(n: number) {
  const v = Math.max(1, Math.min(4, Math.round(n) || 1))
  localStorage.setItem(ACROSS_KEY, String(v))
}

/** Gap between columns on multi-across stock (mm). */
export function getColumnGapMm(): number {
  const n = Number(localStorage.getItem(COLUMN_GAP_KEY))
  return Number.isFinite(n) && n >= 0 && n <= 20 ? n : 2
}

export function setColumnGapMm(mm: number) {
  const v = Math.max(0, Math.min(20, Number(mm) || 0))
  localStorage.setItem(COLUMN_GAP_KEY, String(v))
}

/**
 * Enlarge/shrink printed geometry vs the design (100 = match mm exactly).
 * Useful when the printhead DPI or Zebra fonts look smaller than the preview.
 */
export function getPrintScalePct(): number {
  const n = Number(localStorage.getItem(PRINT_SCALE_KEY))
  if (Number.isFinite(n) && n >= 80 && n <= 200) return Math.round(n)
  return 100
}

export function setPrintScalePct(pct: number) {
  const v = Math.max(80, Math.min(200, Math.round(Number(pct) || 100)))
  localStorage.setItem(PRINT_SCALE_KEY, String(v))
}

/**
 * Rotate the whole label when sending to the printer (design stays as drawn).
 * Use 90° when the canvas is landscape but the physical stock feeds as portrait.
 */
export function getPrintRotateDeg(): PrintRotateDeg {
  const n = Number(localStorage.getItem(PRINT_ROTATE_KEY))
  if (n === 90 || n === 180 || n === 270) return n
  return 0
}

export function setPrintRotateDeg(deg: PrintRotateDeg) {
  const v = deg === 90 || deg === 180 || deg === 270 ? deg : 0
  localStorage.setItem(PRINT_ROTATE_KEY, String(v))
}

export function getPrinterLanguage(): PrinterLanguage {
  const v = localStorage.getItem(LANG_KEY)
  return v === 'tspl' ? 'tspl' : 'zpl'
}

export function setPrinterLanguage(lang: PrinterLanguage) {
  localStorage.setItem(LANG_KEY, lang)
}

/** True when the user (or a prior session) already saved a connection mode. */
export function hasStoredPrinterConnection(): boolean {
  return localStorage.getItem(CONN_KEY) != null
}

/**
 * Initial default when nothing is saved yet:
 * - Desktop (Tauri): Installed OS / Zebra driver
 * - Browser: Network (via central/relay when available)
 */
export function defaultPrinterConnection(): PrinterConnection {
  return isTauri() ? 'os-driver' : 'network'
}

export function getPrinterConnection(): PrinterConnection {
  const v = localStorage.getItem(CONN_KEY)
  if (
    v === 'network' ||
    v === 'os-driver' ||
    v === 'usb-serial' ||
    v === 'browser-print' ||
    v === 'auto'
  ) {
    return v
  }
  // Unset — platform default. Do not write here; callers persist on first use.
  return defaultPrinterConnection()
}

/**
 * Read connection, persisting the platform default the first time so new users
 * land on OS-driver (Tauri) or Network (browser) without overwriting a choice.
 */
export function resolvePrinterConnection(): PrinterConnection {
  if (!hasStoredPrinterConnection()) {
    const d = defaultPrinterConnection()
    setPrinterConnection(d)
    return d
  }
  return getPrinterConnection()
}

export function setPrinterConnection(mode: PrinterConnection) {
  localStorage.setItem(CONN_KEY, mode)
}

export function getOsPrinterName(): string {
  return localStorage.getItem(OS_PRINTER_KEY) ?? ''
}

export function setOsPrinterName(name: string) {
  localStorage.setItem(OS_PRINTER_KEY, name)
}

export function getSerialBaud(): number {
  const n = Number(localStorage.getItem(BAUD_KEY))
  return n > 0 ? n : 9600
}

export function setSerialBaud(baud: number) {
  localStorage.setItem(BAUD_KEY, String(baud))
}

/** User-facing hint for which brands use which language. */
export const LANGUAGE_HINTS: Record<PrinterLanguage, string> = {
  zpl: 'Zebra, SATO (ZPL mode), many network thermals',
  tspl: 'Godex, TSC, some desktop label printers',
}
