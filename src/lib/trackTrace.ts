/**
 * Item-level Track & Trace ledger (local).
 * Registers items when labels print; supports receive / ship / transfer.
 * Sync to ERP via export JSON/CSV — not a full cloud WMS.
 */

import type { DataRow } from '../types/label'
import { udiFromRow, buildUdi } from './udi'

export type TraceStatus =
  | 'labelled'
  | 'in_stock'
  | 'shipped'
  | 'received'
  | 'quarantine'
  | 'scrapped'

export type TraceEventType =
  | 'label_print'
  | 'receive'
  | 'ship'
  | 'transfer'
  | 'quarantine'
  | 'scrap'
  | 'adjust'
  | 'erp_sync'

export type TraceItem = {
  id: string
  di: string
  serial: string
  lot: string
  expiry: string
  sku: string
  productName: string
  udiHri: string
  status: TraceStatus
  location: string
  qty: number
  createdAt: string
  updatedAt: string
}

export type TraceEvent = {
  id: string
  at: string
  itemId: string
  type: TraceEventType
  note: string
  fromLocation?: string
  toLocation?: string
  actor: string
}

const ITEMS_KEY = 'ramko-track-tt-items-v1'
const EVENTS_KEY = 'ramko-track-tt-events-v1'

function loadItems(): TraceItem[] {
  try {
    const raw = localStorage.getItem(ITEMS_KEY)
    if (!raw) return []
    const p = JSON.parse(raw) as TraceItem[]
    return Array.isArray(p) ? p : []
  } catch {
    return []
  }
}

function saveItems(items: TraceItem[]) {
  localStorage.setItem(ITEMS_KEY, JSON.stringify(items.slice(0, 5000)))
}

function loadEvents(): TraceEvent[] {
  try {
    const raw = localStorage.getItem(EVENTS_KEY)
    if (!raw) return []
    const p = JSON.parse(raw) as TraceEvent[]
    return Array.isArray(p) ? p : []
  } catch {
    return []
  }
}

function saveEvents(events: TraceEvent[]) {
  localStorage.setItem(EVENTS_KEY, JSON.stringify(events.slice(0, 20000)))
}

function eid() {
  return `tt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

export function listTraceItems(): TraceItem[] {
  return loadItems()
}

export function listTraceEvents(itemId?: string): TraceEvent[] {
  const all = loadEvents()
  return itemId ? all.filter((e) => e.itemId === itemId) : all
}

export function inventorySummary() {
  const items = loadItems()
  const byStatus: Record<string, number> = {}
  for (const i of items) {
    byStatus[i.status] = (byStatus[i.status] ?? 0) + i.qty
  }
  return {
    totalItems: items.length,
    byStatus,
    uniqueDi: new Set(items.map((i) => i.di).filter(Boolean)).size,
  }
}

export function registerFromPrintRows(
  rows: DataRow[],
  opts?: { actor?: string; location?: string; note?: string },
): TraceItem[] {
  const actor = opts?.actor ?? 'Open'
  const location = opts?.location ?? 'print-station'
  const items = loadItems()
  const events = loadEvents()
  const created: TraceItem[] = []
  const now = new Date().toISOString()

  for (const row of rows) {
    const fields = udiFromRow(row)
    const udi = buildUdi(fields)
    const serial = fields.serial?.trim() || `GEN-${Date.now().toString(36)}`
    const di = udi.di || fields.di || row.sku || 'UNKNOWN'
    const existing = items.find(
      (i) => i.di === di && i.serial === serial && i.lot === (fields.lot ?? ''),
    )
    if (existing) {
      existing.updatedAt = now
      existing.status = 'labelled'
      events.unshift({
        id: eid(),
        at: now,
        itemId: existing.id,
        type: 'label_print',
        note: opts?.note ?? 'Reprint / re-label',
        actor,
      })
      continue
    }
    const item: TraceItem = {
      id: eid(),
      di,
      serial,
      lot: fields.lot?.trim() ?? '',
      expiry: fields.expiryYymmdd ?? '',
      sku: row.sku ?? '',
      productName: row.product_name ?? '',
      udiHri: udi.hri,
      status: 'labelled',
      location,
      qty: Math.max(1, Number(row.qty) || 1),
      createdAt: now,
      updatedAt: now,
    }
    items.unshift(item)
    events.unshift({
      id: eid(),
      at: now,
      itemId: item.id,
      type: 'label_print',
      note: opts?.note ?? 'Label printed',
      toLocation: location,
      actor,
    })
    created.push(item)
  }

  saveItems(items)
  saveEvents(events)
  return created
}

export function applyTraceAction(
  itemId: string,
  type: TraceEventType,
  opts?: { note?: string; location?: string; actor?: string },
): TraceItem | null {
  const items = loadItems()
  const idx = items.findIndex((i) => i.id === itemId)
  if (idx < 0) return null
  const item = items[idx]!
  const now = new Date().toISOString()
  const from = item.location
  let status: TraceStatus = item.status
  let location = item.location

  switch (type) {
    case 'receive':
      status = 'in_stock'
      location = opts?.location ?? 'warehouse'
      break
    case 'ship':
      status = 'shipped'
      location = opts?.location ?? 'outbound'
      break
    case 'transfer':
      status = 'in_stock'
      location = opts?.location ?? item.location
      break
    case 'quarantine':
      status = 'quarantine'
      break
    case 'scrap':
      status = 'scrapped'
      break
    default:
      break
  }

  const next = { ...item, status, location, updatedAt: now }
  items[idx] = next
  const events = loadEvents()
  events.unshift({
    id: eid(),
    at: now,
    itemId,
    type,
    note: opts?.note ?? type,
    fromLocation: from,
    toLocation: location,
    actor: opts?.actor ?? 'Open',
  })
  saveItems(items)
  saveEvents(events)
  return next
}

export function exportLedgerJson(): string {
  return JSON.stringify(
    { items: loadItems(), events: loadEvents(), exportedAt: new Date().toISOString() },
    null,
    2,
  )
}

export function exportLedgerCsv(): string {
  const header =
    'id,di,serial,lot,expiry,sku,productName,status,location,qty,udiHri,updatedAt'
  const rows = loadItems().map((i) =>
    [
      i.id,
      i.di,
      i.serial,
      i.lot,
      i.expiry,
      i.sku,
      JSON.stringify(i.productName),
      i.status,
      i.location,
      i.qty,
      JSON.stringify(i.udiHri),
      i.updatedAt,
    ].join(','),
  )
  return [header, ...rows].join('\n')
}

export function clearTraceLedger() {
  localStorage.removeItem(ITEMS_KEY)
  localStorage.removeItem(EVENTS_KEY)
}
