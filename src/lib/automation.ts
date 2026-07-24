import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import { isTauri } from './print'

export type WatchDropPayload = {
  path: string
  contents: string
  kind: 'csv' | 'json' | 'zpl' | 'tspl' | 'other'
}

export type WatchErrorPayload = {
  path: string
  error: string
}

export type ProveResult = {
  ok: boolean
  validated: boolean
  printed: boolean
  message: string
  zpl_preview: string
}

export type ApiStatus = {
  running: boolean
  listen_port: number
  printer_host: string
  printer_port: number
  has_template: boolean
}

export async function startWatchFolder(path: string): Promise<void> {
  if (!isTauri()) throw new Error('Watch folder requires the desktop app')
  await invoke('start_watch_folder', { path })
}

export async function stopWatchFolder(): Promise<void> {
  if (!isTauri()) return
  await invoke('stop_watch_folder')
}

export async function finalizeWatchFile(path: string): Promise<string> {
  if (!isTauri()) throw new Error('Desktop required')
  return invoke<string>('finalize_watch_file', { path })
}

export async function rejectWatchFile(path: string): Promise<string> {
  if (!isTauri()) throw new Error('Desktop required')
  return invoke<string>('reject_watch_file', { path })
}

export async function onWatchDrop(
  handler: (payload: WatchDropPayload) => void,
): Promise<UnlistenFn> {
  return listen<WatchDropPayload>('watch-drop', (e) => handler(e.payload))
}

export async function onWatchError(
  handler: (payload: WatchErrorPayload) => void,
): Promise<UnlistenFn> {
  return listen<WatchErrorPayload>('watch-error', (e) => handler(e.payload))
}

export async function setPrintTemplate(templateJson: string): Promise<void> {
  if (!isTauri()) return
  await invoke('set_print_template', { templateJson })
}

export async function proveZplPrint(opts: {
  host: string
  port: number
  send: boolean
}): Promise<ProveResult> {
  if (!isTauri()) throw new Error('Prove print requires the desktop app')
  return invoke<ProveResult>('prove_zpl_print', {
    host: opts.host,
    port: opts.port,
    send: opts.send,
  })
}

export async function validateZplCmd(zplData: string): Promise<void> {
  if (!isTauri()) {
    if (!zplData.includes('^XA') || !zplData.includes('^XZ')) {
      throw new Error('ZPL missing ^XA/^XZ')
    }
    return
  }
  await invoke('validate_zpl_cmd', { zplData })
}

export async function startPrintApi(opts: {
  listenPort: number
  printerHost: string
  printerPort: number
}): Promise<void> {
  if (!isTauri()) throw new Error('Print API requires the desktop app')
  await invoke('start_print_api', {
    listenPort: opts.listenPort,
    printerHost: opts.printerHost,
    printerPort: opts.printerPort,
  })
}

export async function stopPrintApi(): Promise<void> {
  if (!isTauri()) return
  await invoke('stop_print_api')
}

export async function getPrintApiStatus(): Promise<ApiStatus | null> {
  if (!isTauri()) return null
  return invoke<ApiStatus>('get_print_api_status')
}
