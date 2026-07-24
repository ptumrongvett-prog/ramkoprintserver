/** USB serial raw print (Chrome / Edge / Tauri webview). Works with many USB thermal printers. */

interface SerialPortLike {
  open(options: {
    baudRate: number
    dataBits?: number
    stopBits?: number
    parity?: string
  }): Promise<void>
  close(): Promise<void>
  writable: WritableStream<Uint8Array> | null
}

interface SerialNavigator extends Navigator {
  serial?: {
    requestPort(): Promise<SerialPortLike>
  }
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator
}

export async function printRawViaSerial(
  data: string,
  baudRate: number,
): Promise<string> {
  if (!isWebSerialSupported()) {
    throw new Error(
      'USB serial print needs Chrome or Edge (Web Serial). Or use desktop app + network IP.',
    )
  }

  const nav = navigator as SerialNavigator
  const port = await nav.serial!.requestPort()
  await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' })

  try {
    const enc = new TextEncoder()
    const bytes = enc.encode(data)
    const writer = port.writable!.getWriter()
    const chunk = 4096
    for (let i = 0; i < bytes.length; i += chunk) {
      await writer.write(bytes.subarray(i, i + chunk))
    }
    writer.releaseLock()
    await port.close()
    return `USB serial @ ${baudRate} baud`
  } catch (e) {
    try {
      await port.close()
    } catch {
      /* ignore */
    }
    throw e
  }
}
