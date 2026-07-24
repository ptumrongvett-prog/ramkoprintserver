/**
 * Master parts database client — always reads/writes the relay live file.
 * Never embeds the catalog in the static frontend bundle.
 */

import {
  isMasterBound,
  loadRelayConfig,
  type RelayConfig,
} from './relay'

export type MasterPart = {
  id: string
  part: string
  description: string
  customer: string
  updatedAt?: string
}

export type PartsListResult = {
  parts: MasterPart[]
  count: number
  updatedAt: string
}

async function partsFetch<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
  cfg: RelayConfig = loadRelayConfig(),
): Promise<T> {
  if (!isMasterBound(cfg)) {
    throw new Error(
      'Master server required for the parts database — set Master server URL in Data & Print.',
    )
  }

  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(),
    init.timeoutMs ?? 12000,
  )
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Cache-Control': 'no-store',
  }
  if (init.body) headers['Content-Type'] = 'application/json'
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`

  let res: Response
  try {
    res = await fetch(`${cfg.url}${path}`, {
      ...init,
      cache: 'no-store',
      headers: {
        ...headers,
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: controller.signal,
    })
  } catch (err) {
    const why =
      err instanceof Error && err.name === 'AbortError'
        ? 'timed out'
        : 'is unreachable'
    throw new Error(`Master server ${why} — parts database unavailable`)
  } finally {
    clearTimeout(timer)
  }

  if (path === '/parts/export' && res.ok) {
    const csv = await res.text()
    return { csv, count: csv.split(/\r?\n/).filter((l) => l.trim()).length - 1 } as T
  }

  const json = (await res.json().catch(() => null)) as
    | ({ error?: string } & T)
    | null
  if (!res.ok) {
    const detail = json?.error ?? `HTTP ${res.status}`
    throw new Error(
      res.status === 401
        ? `Master server rejected the token (${detail})`
        : detail,
    )
  }
  if (!json) throw new Error('Master server sent an unreadable response')
  return json
}

export async function fetchMasterParts(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<PartsListResult> {
  const res = await partsFetch<PartsListResult>('/parts', { timeoutMs: 15000 }, cfg)
  return {
    parts: Array.isArray(res.parts) ? res.parts : [],
    count: res.count ?? res.parts?.length ?? 0,
    updatedAt: res.updatedAt ?? '',
  }
}

export async function createMasterPart(
  row: Pick<MasterPart, 'part' | 'description' | 'customer'>,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<MasterPart> {
  const res = await partsFetch<{ part: MasterPart }>(
    '/parts',
    { method: 'POST', body: JSON.stringify(row) },
    cfg,
  )
  return res.part
}

export async function updateMasterPart(
  id: string,
  patch: Partial<Pick<MasterPart, 'part' | 'description' | 'customer'>>,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<MasterPart> {
  const res = await partsFetch<{ part: MasterPart }>(
    `/parts/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
    cfg,
  )
  return res.part
}

export async function deleteMasterPart(
  id: string,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<boolean> {
  const res = await partsFetch<{ deleted: boolean }>(
    `/parts/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    cfg,
  )
  return Boolean(res.deleted)
}

export async function replaceMasterParts(
  parts: Array<Pick<MasterPart, 'part' | 'description' | 'customer'> & { id?: string }>,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<number> {
  const res = await partsFetch<{ count: number }>(
    '/parts',
    { method: 'PUT', body: JSON.stringify({ parts }), timeoutMs: 30000 },
    cfg,
  )
  return res.count ?? 0
}

export async function importMasterParts(
  opts: { csv?: string; text?: string; rows?: Array<Partial<MasterPart>>; replace?: boolean },
  cfg: RelayConfig = loadRelayConfig(),
): Promise<{ added: number; skipped: number; count: number }> {
  const res = await partsFetch<{ added: number; skipped: number; count: number }>(
    '/parts/import',
    {
      method: 'POST',
      body: JSON.stringify(opts),
      timeoutMs: 30000,
    },
    cfg,
  )
  return {
    added: res.added ?? 0,
    skipped: res.skipped ?? 0,
    count: res.count ?? 0,
  }
}

export async function exportMasterPartsCsv(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<string> {
  const res = await partsFetch<{ csv: string }>('/parts/export', { timeoutMs: 20000 }, cfg)
  return res.csv
}

/** Case-insensitive part # lookup for print/sample field merge. */
export function lookupPartByNumber(
  parts: MasterPart[],
  partNumber: string,
): MasterPart | null {
  const needle = partNumber.trim().toLowerCase()
  if (!needle) return null
  return parts.find((p) => p.part.trim().toLowerCase() === needle) ?? null
}

/** Map a master part into common sample/print field names. */
export function partToSampleFields(part: MasterPart): Record<string, string> {
  return {
    sku: part.part,
    part: part.part,
    'Part#': part.part,
    description: part.description,
    desc: part.description,
    'DESC#': part.description,
    customer: part.customer,
    CUSTOMER: part.customer,
  }
}
