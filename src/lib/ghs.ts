/**
 * GHS (Globally Harmonized System) chemical label pack.
 * Pictogram artwork: Wikimedia Commons GHS SVGs (public domain),
 * cached under `public/symbols/ghs/`.
 */

export type GhsPictogramId =
  | 'GHS01'
  | 'GHS02'
  | 'GHS03'
  | 'GHS04'
  | 'GHS05'
  | 'GHS06'
  | 'GHS07'
  | 'GHS08'
  | 'GHS09'

export type GhsSignal = 'Danger' | 'Warning' | ''

export type GhsPictogram = {
  id: GhsPictogramId
  name: string
  /** Short label drawn in the diamond */
  mark: string
  color: string
}

export const GHS_PICTOGRAMS: GhsPictogram[] = [
  { id: 'GHS01', name: 'Explosive', mark: 'EXP', color: '#c8102e' },
  { id: 'GHS02', name: 'Flammable', mark: 'FL', color: '#c8102e' },
  { id: 'GHS03', name: 'Oxidizing', mark: 'OX', color: '#c8102e' },
  { id: 'GHS04', name: 'Compressed Gas', mark: 'GAS', color: '#c8102e' },
  { id: 'GHS05', name: 'Corrosive', mark: 'COR', color: '#c8102e' },
  { id: 'GHS06', name: 'Toxic', mark: 'TOX', color: '#c8102e' },
  { id: 'GHS07', name: 'Harmful', mark: '!', color: '#c8102e' },
  { id: 'GHS08', name: 'Health Hazard', mark: 'HH', color: '#c8102e' },
  { id: 'GHS09', name: 'Environmental Hazard', mark: 'ENV', color: '#c8102e' },
]

/** Common hazard class → suggested pictograms + signal. */
export const GHS_HAZARD_PRESETS: {
  id: string
  label: string
  signal: GhsSignal
  pictograms: GhsPictogramId[]
  hCodes: string[]
  pCodes: string[]
}[] = [
  {
    id: 'flammable-liquid',
    label: 'Flammable liquid',
    signal: 'Danger',
    pictograms: ['GHS02'],
    hCodes: ['H225', 'H315'],
    pCodes: ['P210', 'P280', 'P370+P378'],
  },
  {
    id: 'acute-tox',
    label: 'Acute toxicity',
    signal: 'Danger',
    pictograms: ['GHS06'],
    hCodes: ['H301', 'H311'],
    pCodes: ['P264', 'P301+P310', 'P405'],
  },
  {
    id: 'corrosive',
    label: 'Skin corrosion',
    signal: 'Danger',
    pictograms: ['GHS05'],
    hCodes: ['H314'],
    pCodes: ['P260', 'P280', 'P305+P351+P338'],
  },
  {
    id: 'irritant',
    label: 'Skin/eye irritant',
    signal: 'Warning',
    pictograms: ['GHS07'],
    hCodes: ['H315', 'H319'],
    pCodes: ['P264', 'P280', 'P305+P351+P338'],
  },
  {
    id: 'health',
    label: 'Specific target organ / carcinogen',
    signal: 'Danger',
    pictograms: ['GHS08'],
    hCodes: ['H350', 'H372'],
    pCodes: ['P201', 'P260', 'P308+P313'],
  },
  {
    id: 'env',
    label: 'Aquatic hazard',
    signal: 'Warning',
    pictograms: ['GHS09'],
    hCodes: ['H411'],
    pCodes: ['P273', 'P391', 'P501'],
  },
]

/** App-served official GHS diamond artwork (see `public/symbols/ghs/`). */
export function ghsPictogramPublicUrl(id: GhsPictogramId): string {
  return `/symbols/ghs/${id}.svg`
}

/**
 * Sync preview URL for `<img>` / picker thumbs.
 * Prefer `resolveGhsPictogramDataUrl` when writing into a saved label
 * so templates stay portable without the web server path.
 */
export function ghsPictogramSvgDataUrl(id: GhsPictogramId): string {
  return ghsPictogramPublicUrl(id)
}

/** Embed the GHS SVG as a data URL for print / FS01 / offline templates. */
export async function resolveGhsPictogramDataUrl(
  id: GhsPictogramId,
): Promise<string> {
  const res = await fetch(ghsPictogramPublicUrl(id))
  if (!res.ok) {
    throw new Error(`GHS symbol ${id} not found (HTTP ${res.status})`)
  }
  const svg = await res.text()
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** Extra shop warning triangle (ISO-style) — not a GHS diamond. */
export function warningTriangleSvgDataUrl(): string {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" fill="white"/>
  <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="8" stroke-linejoin="round"/>
  <rect x="58" y="48" width="12" height="36" rx="2" fill="#111"/>
  <circle cx="64" cy="98" r="6" fill="#111"/>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export type GhsLabelDraft = {
  productName: string
  signal: GhsSignal
  pictogramIds: GhsPictogramId[]
  hCodes: string[]
  pCodes: string[]
  supplier: string
  cas?: string
}

export function ghsToSampleData(draft: GhsLabelDraft): Record<string, string> {
  return {
    product_name: draft.productName,
    signal_word: draft.signal,
    h_statements: draft.hCodes.join('; '),
    p_statements: draft.pCodes.join('; '),
    pictograms: draft.pictogramIds.join(','),
    supplier: draft.supplier,
    cas: draft.cas ?? '',
    sku: draft.cas || draft.productName.slice(0, 12),
    lot: '',
    gtin: '',
    serial: '',
  }
}
