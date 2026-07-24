import { invoke } from '@tauri-apps/api/core'

declare global {
  interface Window {
    BrowserPrint?: {
      getDefaultDevice: (
        type: string,
        success: (device: ZebraDevice | null) => void,
        error: (err: string) => void,
      ) => void
      getLocalDevices: (
        success: (devices: ZebraDevice[]) => void,
        error: (err: string) => void,
        type?: string,
      ) => void
    }
  }
}

type ZebraDevice = {
  name?: string
  uid?: string
  send: (
    data: string,
    success?: () => void,
    error?: (err: string) => void,
  ) => void
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/** Raw network print — ZPL, TSPL, EPL, or any text the printer accepts (Tauri desktop). */
export async function sendRawTcp(
  host: string,
  port: number,
  data: string,
): Promise<void> {
  if (!isTauri()) {
    throw new Error(
      'Network raw print requires the Ramko Track desktop app (npm run tauri:dev). Use USB serial or download in the browser.',
    )
  }
  await invoke('send_raw_tcp', { host, port, data })
}

/** @deprecated use sendRawTcp */
export const sendZplTcp = sendRawTcp

const OS_DRIVER_DESKTOP_HINT =
  'OS / Zebra driver printing requires the Ramko Track desktop app (npm run tauri:dev, or the built .app). A normal browser at localhost:1420 or a Cloudflare URL cannot see installed printers.'

/** List printers installed in the OS (Zebra ZDesigner, CUPS, etc.). Desktop only. */
export async function listOsPrinters(): Promise<string[]> {
  if (!isTauri()) {
    throw new Error(OS_DRIVER_DESKTOP_HINT)
  }
  return invoke<string[]>('list_os_printers')
}

/** Send raw ZPL/TSPL through an installed OS printer driver. Desktop only. */
export async function sendRawNamedPrinter(
  printerName: string,
  data: string,
): Promise<void> {
  if (!isTauri()) {
    throw new Error(OS_DRIVER_DESKTOP_HINT)
  }
  const name = printerName.trim()
  if (!name) {
    throw new Error('Pick an installed OS printer first (Refresh list)')
  }
  try {
    await invoke('send_raw_named_printer', { printerName: name, data })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    throw new Error(msg || `OS driver print failed for “${name}”`)
  }
}

function browserPrint(): NonNullable<typeof window.BrowserPrint> {
  const bp = window.BrowserPrint
  if (!bp) {
    throw new Error(
      'Zebra Browser Print agent not detected. Install Zebra Browser Print, or use TCP / USB serial / download.',
    )
  }
  return bp
}

export function listBrowserPrintDevices(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const bp = window.BrowserPrint
    if (!bp) {
      reject(new Error('Browser Print not available'))
      return
    }
    bp.getLocalDevices(
      (devices) => {
        resolve(
          (devices || []).map((d) => d.name || d.uid || 'Zebra printer'),
        )
      },
      (err) => reject(new Error(err || 'Browser Print device lookup failed')),
      'printer',
    )
  })
}

/** Send ZPL via Zebra Browser Print local agent. */
export function sendZplBrowserPrint(
  zpl: string,
  deviceName?: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let bp: NonNullable<typeof window.BrowserPrint>
    try {
      bp = browserPrint()
    } catch (e) {
      reject(e)
      return
    }

    const sendTo = (device: ZebraDevice | null) => {
      if (!device) {
        reject(new Error('No Zebra printer in Browser Print'))
        return
      }
      device.send(
        zpl,
        () => resolve(device.name || 'Zebra printer'),
        (err) => reject(new Error(err || 'Browser Print send failed')),
      )
    }

    if (deviceName) {
      bp.getLocalDevices(
        (devices) => {
          const match =
            devices?.find((d) => d.name === deviceName) ?? devices?.[0]
          sendTo(match ?? null)
        },
        (err) => reject(new Error(err || 'Browser Print device lookup failed')),
        'printer',
      )
      return
    }

    bp.getDefaultDevice(
      'printer',
      sendTo,
      (err) => reject(new Error(err || 'Browser Print default device failed')),
    )
  })
}
