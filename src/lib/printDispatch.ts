import type { DataRow, LabelDocument } from '../types/label'
import { batchToTspl } from './tspl'
import { batchToZpl } from './zpl'
import { saveText } from './exportLabel'
import {
  getColumnGapMm,
  getLabelsAcross,
  getOsPrinterName,
  getPrinterConnection,
  getPrinterLanguage,
  getPrintScalePct,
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
import { isRelayPrintEnabled, loadRelayConfig, relayPrint } from './relay'

export type PrintDispatchResult = {
  method:
    | 'relay'
    | 'tcp'
    | 'bridge'
    | 'os-driver'
    | 'usb-serial'
    | 'browser-print'
    | 'download'
  detail: string
  payload: string
}

export type NetworkSendResult = { method: 'relay' | 'tcp' | 'bridge'; detail: string }

/**
 * Raw :9100 print by whichever route this browser has: the LAN relay first
 * (works without the desktop app), then the desktop app's own socket,
 * then the local Node print-bridge.
 */
export async function sendViaNetwork(
  host: string,
  port: number,
  payload: string,
): Promise<NetworkSendResult> {
  const errors: string[] = []
  const relay = loadRelayConfig()

  // Browser: try Vite print-bridge first (same origin). Relay often fails health
  // checks under Chrome local-network rules even when `npm run relay` is up.
  if (!isTauri()) {
    try {
      const detail = await sendRawViaBridge(host, port, payload)
      return { method: 'bridge', detail }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Print bridge failed')
    }
  }

  if (isRelayPrintEnabled(relay)) {
    try {
      const detail = await relayPrint({ payload, host, port }, relay)
      return { method: 'relay', detail }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Relay print failed')
    }
  }

  if (isTauri()) {
    try {
      await sendRawTcp(host, port, payload)
      return { method: 'tcp', detail: `${host}:${port}` }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'TCP failed')
    }
  } else if (!errors.length) {
    errors.push(
      'Network print needs the Vite print bridge (npm run dev) or central server (npm run relay)',
    )
  }

  throw new Error(errors.join(' · '))
}

export async function buildPrintPayload(
  doc: LabelDocument,
  rows: DataRow[],
  lang: PrinterLanguage = getPrinterLanguage(),
): Promise<string> {
  const layout = {
    labelsAcross: getLabelsAcross(),
    columnGapMm: getColumnGapMm(),
    fillAcross: true,
    printScale: getPrintScalePct() / 100,
  }
  if (lang === 'tspl') return batchToTspl(doc, rows, layout)
  return batchToZpl(doc, rows, layout)
}

function slug(name: string): string {
  return name.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '') || 'label'
}

async function downloadFallback(
  payload: string,
  doc: LabelDocument,
  lang: PrinterLanguage,
): Promise<PrintDispatchResult> {
  const ext = lang === 'tspl' ? 'tspl' : 'zpl'
  const saved = await saveText(payload, `${slug(doc.name)}.${ext}`)
  return {
    method: 'download',
    detail:
      saved.via === 'share'
        ? `Saved .${ext} → ${saved.path}`
        : `Saved .${ext} — send via printer utility or TCP`,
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
      // Explicit OS-driver mode: do not silently download / fall through.
      if (connection === 'os-driver') {
        throw new Error(errors.join(' · '))
      }
    }
  } else if (tryOs && connection === 'os-driver' && !isTauri()) {
    throw new Error(
      'OS / Zebra driver printing requires the Ramko Track desktop app (npm run tauri:dev, or the built .app). Browser sessions cannot use installed printers — use Network + central server, Browser Print, or PDF instead.',
    )
  } else if (tryOs && connection === 'os-driver' && !osName) {
    throw new Error(
      'Pick an installed OS printer (Refresh list after adding ZT510 in System Settings / Zebra Setup Utilities)',
    )
  }

  if (tryNetwork) {
    try {
      const sent = await sendViaNetwork(opts.host.trim(), opts.port, payload)
      return { method: sent.method, detail: sent.detail, payload }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Network print failed')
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

  if (opts.strict || connection === 'os-driver') {
    throw new Error(errors.join(' · ') || 'No print path available')
  }

  return await downloadFallback(payload, opts.doc, lang)
}

export async function probePrintPaths(): Promise<string[]> {
  const paths: string[] = []
  const relay = loadRelayConfig()
  if (isRelayPrintEnabled(relay)) {
    paths.push(`Central relay → printer :9100 (${relay.url})`)
  }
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
