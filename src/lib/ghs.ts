/**
 * GHS (Globally Harmonized System) chemical label pack.
 * Pictograms are simplified geometric SVG stand-ins (not official UN artwork).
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
  { id: 'GHS01', name: 'Exploding bomb', mark: 'EXP', color: '#c9a227' },
  { id: 'GHS02', name: 'Flame', mark: 'FL', color: '#c9a227' },
  { id: 'GHS03', name: 'Flame over circle', mark: 'OX', color: '#c9a227' },
  { id: 'GHS04', name: 'Gas cylinder', mark: 'GAS', color: '#c9a227' },
  { id: 'GHS05', name: 'Corrosion', mark: 'COR', color: '#c9a227' },
  { id: 'GHS06', name: 'Skull and crossbones', mark: 'TOX', color: '#c9a227' },
  { id: 'GHS07', name: 'Exclamation mark', mark: '!', color: '#c9a227' },
  { id: 'GHS08', name: 'Health hazard', mark: 'HH', color: '#c9a227' },
  { id: 'GHS09', name: 'Environment', mark: 'ENV', color: '#c9a227' },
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

/** Inner black icon paths (simplified UN GHS diamond style — not licensed art). */
function ghsIconPath(id: GhsPictogramId): string {
  switch (id) {
    case 'GHS02': // flame
      return '<path d="M64 28c8 14 4 24-2 32 10 2 18 12 18 24 0 14-12 24-26 24s-26-10-26-24c0-10 6-18 14-22-2-8 2-20 22-34z" fill="#111"/>'
    case 'GHS05': // corrosion
      return '<path d="M40 48h48v8H40zm8 12h32l-6 28H54zm-4 36h40v8H44z" fill="#111"/><circle cx="48" cy="40" r="6" fill="#111"/><circle cx="80" cy="40" r="6" fill="#111"/>'
    case 'GHS06': // skull
      return '<circle cx="64" cy="52" r="22" fill="#111"/><circle cx="56" cy="50" r="4" fill="#fff"/><circle cx="72" cy="50" r="4" fill="#fff"/><path d="M56 66h16l-4 10h-8z" fill="#fff"/>'
    case 'GHS07': // exclamation
      return '<rect x="58" y="36" width="12" height="36" rx="2" fill="#111"/><circle cx="64" cy="86" r="7" fill="#111"/>'
    case 'GHS08': // health hazard
      return '<path d="M64 30l22 38H42z" fill="none" stroke="#111" stroke-width="6"/><circle cx="64" cy="78" r="8" fill="#111"/>'
    case 'GHS09': // environment
      return '<path d="M40 70c8-20 24-28 40-20 4 12-2 28-16 34-12 4-22-2-24-14z" fill="#111"/><path d="M70 48c10 2 18 12 16 24" fill="none" stroke="#111" stroke-width="4"/>'
    default:
      return `<text x="64" y="72" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" font-weight="700" fill="#111">${GHS_PICTOGRAMS.find((x) => x.id === id)?.mark ?? '!'}</text>`
  }
}

export function ghsPictogramSvgDataUrl(id: GhsPictogramId): string {
  const p = GHS_PICTOGRAMS.find((x) => x.id === id) ?? GHS_PICTOGRAMS[6]!
  // Red-bordered white diamond (common workplace GHS presentation) + black icon.
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" fill="white"/>
  <polygon points="64,6 122,64 64,122 6,64" fill="#fff" stroke="#c8102e" stroke-width="6"/>
  ${ghsIconPath(id)}
  <text x="64" y="124" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" fill="#444">${p.id}</text>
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
