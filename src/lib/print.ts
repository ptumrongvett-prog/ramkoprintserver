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
  send: (
    data: string,
    success?: () => void,
    error?: (err: string) => void,
  ) => void
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/** Send raw ZPL over TCP (Tauri desktop only). Default Zebra port 9100. */
export async function sendZplTcp(
  host: string,
  port: number,
  zpl: string,
): Promise<void> {
  if (!isTauri()) {
    throw new Error('TCP print requires the Ramko Track desktop app (Tauri)')
  }
  await invoke('send_raw_tcp', { host, port, data: zpl })
}

/** Send via Zebra Browser Print local agent if installed. */
export function sendZplBrowserPrint(zpl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const bp = window.BrowserPrint
    if (!bp) {
      reject(
        new Error(
          'Zebra Browser Print not found. Install it, or use Download ZPL / TCP print.',
        ),
      )
      return
    }
    bp.getDefaultDevice(
      'printer',
      (device) => {
        if (!device) {
          reject(new Error('No default Zebra printer found in Browser Print'))
          return
        }
        device.send(
          zpl,
          () => resolve(device.name || 'Zebra printer'),
          (err) => reject(new Error(err || 'Browser Print send failed')),
        )
      },
      (err) => reject(new Error(err || 'Browser Print device lookup failed')),
    )
  })
}
