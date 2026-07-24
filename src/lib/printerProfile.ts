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

export function getPrinterLanguage(): PrinterLanguage {
  const v = localStorage.getItem(LANG_KEY)
  return v === 'tspl' ? 'tspl' : 'zpl'
}

export function setPrinterLanguage(lang: PrinterLanguage) {
  localStorage.setItem(LANG_KEY, lang)
}

export function getPrinterConnection(): PrinterConnection {
  const v = localStorage.getItem(CONN_KEY)
  if (
    v === 'network' ||
    v === 'os-driver' ||
    v === 'usb-serial' ||
    v === 'browser-print'
  ) {
    return v
  }
  return 'auto'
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
