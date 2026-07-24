import type { DataRow, LabelDocument } from '../types/label'
import { batchToTspl } from './tspl'
import { batchToZpl } from './zpl'
import { downloadText } from './exportLabel'
import {
  getOsPrinterName,
  getPrinterConnection,
  getPrinterLanguage,
  getSerialBaud,
  type PrinterConnection,
  type PrinterLanguage,
} from './printerProfile'
import {
  isTauri,
  listBrowserPrintDevices,
  sendRawNamedPrinter,
  sendRawTcp,
  sendRawViaBridge,
  sendZplBrowserPrint,
} from './print'
import { isWebSerialSupported, printRawViaSerial } from './printSerial'

export type PrintDispatchResult = {
  method:
    | 'tcp'
    | 'bridge'
    | 'os-driver'
    | 'usb-serial'
    | 'browser-print'
    | 'download'
  detail: string
  payload: string
}

export async function buildPrintPayload(
  doc: LabelDocument,
  rows: DataRow[],
  lang: PrinterLanguage = getPrinterLanguage(),
): Promise<string> {
  if (lang === 'tspl') return batchToTspl(doc, rows)
  return batchToZpl(doc, rows)
}

function slug(name: string): string {
  return name.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '') || 'label'
}

function downloadFallback(
  payload: string,
  doc: LabelDocument,
  lang: PrinterLanguage,
): PrintDispatchResult {
  const ext = lang === 'tspl' ? 'tspl' : 'zpl'
  downloadText(payload, `${slug(doc.name)}.${ext}`)
  return {
    method: 'download',
    detail: `Saved .${ext} — send via printer utility or TCP`,
    payload,
  }
}

export type DispatchPrintOptions = {
  doc: LabelDocument
  rows: DataRow[]
  host: string
  port: number
  lang?: PrinterLanguage
  connection?: PrinterConnection
  /** Installed OS / Zebra driver printer name */
  osPrinterName?: string
  strict?: boolean
}

/** Print: OS driver → TCP → USB serial → Browser Print → download. */
export async function dispatchPrint(
  opts: DispatchPrintOptions,
): Promise<PrintDispatchResult> {
  const lang = opts.lang ?? getPrinterLanguage()
  const connection = opts.connection ?? getPrinterConnection()
  const payload = await buildPrintPayload(opts.doc, opts.rows, lang)
  const errors: string[] = []
  const osName = (opts.osPrinterName ?? getOsPrinterName()).trim()

  const tryOs = connection === 'auto' || connection === 'os-driver'
  const tryNetwork =
    connection === 'auto' || connection === 'network'
  const tryUsb = connection === 'auto' || connection === 'usb-serial'
  const tryBrowser =
    (connection === 'auto' || connection === 'browser-print') && lang === 'zpl'

  if (tryOs && isTauri() && osName) {
    try {
      await sendRawNamedPrinter(osName, payload)
      return { method: 'os-driver', detail: osName, payload }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'OS driver print failed')
    }
  } else if (tryOs && connection === 'os-driver' && !isTauri()) {
    errors.push('OS / Zebra driver print needs desktop app (tauri:dev)')
  } else if (tryOs && connection === 'os-driver' && !osName) {
    errors.push('Pick an installed OS printer (Zebra Setup Utilities)')
  }

  if (tryNetwork && isTauri()) {
    try {
      await sendRawTcp(opts.host.trim(), opts.port, payload)
      return { method: 'tcp', detail: `${opts.host}:${opts.port}`, payload }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'TCP failed')
    }
  } else if (tryNetwork) {
    // No raw sockets in a browser — hand the bytes to the local Node bridge.
    try {
      const detail = await sendRawViaBridge(opts.host.trim(), opts.port, payload)
      return { method: 'bridge', detail, payload }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Print bridge failed')
    }
  }

  if (tryUsb && isWebSerialSupported()) {
    try {
      const detail = await printRawViaSerial(payload, getSerialBaud())
      return { method: 'usb-serial', detail, payload }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'USB serial failed')
    }
  }

  if (tryBrowser) {
    try {
      const detail = await sendZplBrowserPrint(payload)
      return { method: 'browser-print', detail, payload }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Browser Print failed')
    }
  }

  if (opts.strict) {
    throw new Error(errors.join(' · ') || 'No print path available')
  }

  return downloadFallback(payload, opts.doc, lang)
}

export async function probePrintPaths(): Promise<string[]> {
  const paths: string[] = []
  if (isTauri()) {
    paths.push('Network TCP (:9100) via desktop app')
    paths.push('OS / Zebra installed drivers (named printer)')
  }
  if (isWebSerialSupported()) paths.push('USB serial (Web Serial)')
  try {
    const devs = await listBrowserPrintDevices()
    if (devs.length) paths.push(`Zebra Browser Print (${devs.length} device(s))`)
  } catch {
    /* agent not running */
  }
  paths.push('Download ZPL/TSPL or PDF for any OS driver')
  return paths
}
