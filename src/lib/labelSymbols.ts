/**
 * Pictograms for canvas right-click → Add symbol…
 * GHS: official diamonds from `public/symbols/ghs/` (Wikimedia PD).
 * Lab safety groups follow ICI Scientific categories:
 * https://www.iciscientific.com/blogs/lab-safety-symbols
 */

import {
  GHS_PICTOGRAMS,
  ghsPictogramPublicUrl,
  resolveGhsPictogramDataUrl,
  type GhsPictogramId,
  warningTriangleSvgDataUrl,
} from './ghs'

export type ShopSymbolId =
  // Fire (ICI)
  | 'FIRE_EXTINGUISHER'
  | 'FLAMMABLE_SIGN'
  | 'NO_OPEN_FLAMES'
  | 'OXIDIZER_SIGN'
  | 'NO_SMOKING'
  | 'FIRE_HOSE'
  | 'FIRE_ALARM'
  | 'FIRE'
  // Hazard (ICI + common lab)
  | 'WARN'
  | 'BIOHAZARD'
  | 'CORROSIVE_SIGN'
  | 'EXPLOSIVE_SIGN'
  | 'HEALTH_SIGN'
  | 'HIGH_VOLTAGE'
  | 'LASER'
  | 'LOW_TEMP'
  | 'TOXIC_SIGN'
  | 'UV_LIGHT'
  | 'HOT_SURFACE'
  | 'CHEMICAL'
  | 'IRRITANT'
  | 'MAGNETIC'
  | 'SHARP'
  | 'SLIPPERY'
  | 'CRUSH'
  // Physical (ICI + PPE)
  | 'MASK'
  | 'EYEWASH'
  | 'GLASSES'
  | 'FACE_SHIELD'
  | 'FIRST_AID'
  | 'SAFETY_SHOWER'
  | 'NO_FOOD'
  | 'GLOVES'
  | 'NO_PACEMAKER'
  | 'EAR_PROTECTION'
  | 'HARD_HAT'
  | 'SAFETY_BOOTS'
  | 'LAB_COAT'
  | 'WASH_HANDS'
  | 'EXIT'
  | 'ASSEMBLY'
  | 'EMERGENCY_PHONE'
  | 'MANDATORY'
  | 'PROHIBITED'
  // Radiation (ICI)
  | 'RADIATION'
  | 'NON_IONIZING'
  | 'OPTICAL_RADIATION'
  | 'XRAY'
  // Packaging / marks
  | 'FRAGILE'
  | 'THIS_WAY_UP'
  | 'KEEP_DRY'
  | 'DO_NOT_STACK'
  | 'RECYCLE'
  | 'FOOD_SAFE'
  | 'TEMPERATURE'
  | 'HANDLE_CARE'
  | 'ESD'
  | 'BATTERY'
  | 'INFO'
  | 'CHECK'
  | 'CROSS'
  | 'STAR'
  | 'ARROW_UP'
  | 'ARROW_DOWN'
  | 'ARROW_LEFT'
  | 'ARROW_RIGHT'
  | 'CE'
  | 'ROHS'
  | 'QR_HINT'
  | 'LOCK'
  | 'UNLOCK'
  | 'WRENCH'
  | 'GEAR'

export type LabelSymbolId = GhsPictogramId | ShopSymbolId

export type LabelSymbolGroup =
  | 'ghs'
  | 'fire'
  | 'hazard'
  | 'physical'
  | 'radiation'
  | 'packaging'
  | 'marks'

export type LabelSymbol = {
  id: LabelSymbolId
  name: string
  group: LabelSymbolGroup
}

const GHS_IDS = GHS_PICTOGRAMS.map((p) => p.id)

/** Lab-safety groups from ICI Scientific article (not GHS diamonds). */
export const SAFETY_GROUPS: LabelSymbolGroup[] = [
  'fire',
  'hazard',
  'physical',
  'radiation',
]

export const LABEL_SYMBOLS: LabelSymbol[] = [
  // GHS diamonds (official artwork)
  ...GHS_PICTOGRAMS.map((p) => ({
    id: p.id as LabelSymbolId,
    name: `${p.id}: ${p.name}`,
    group: 'ghs' as const,
  })),
  // —— Fire safety (ICI) ——
  { id: 'FIRE_EXTINGUISHER', name: 'Fire extinguisher', group: 'fire' },
  { id: 'FLAMMABLE_SIGN', name: 'Flammable', group: 'fire' },
  { id: 'NO_OPEN_FLAMES', name: 'No open flames', group: 'fire' },
  { id: 'OXIDIZER_SIGN', name: 'Oxidizing material', group: 'fire' },
  { id: 'NO_SMOKING', name: 'No smoking', group: 'fire' },
  { id: 'FIRE_HOSE', name: 'Fire hose', group: 'fire' },
  { id: 'FIRE_ALARM', name: 'Fire alarm', group: 'fire' },
  { id: 'FIRE', name: 'Fire hazard', group: 'fire' },
  // —— Hazard symbols (ICI) ——
  { id: 'BIOHAZARD', name: 'Biohazard', group: 'hazard' },
  { id: 'CORROSIVE_SIGN', name: 'Corrosive material', group: 'hazard' },
  { id: 'EXPLOSIVE_SIGN', name: 'Explosive material', group: 'hazard' },
  { id: 'WARN', name: 'General warning', group: 'hazard' },
  { id: 'HEALTH_SIGN', name: 'Health hazard', group: 'hazard' },
  { id: 'HIGH_VOLTAGE', name: 'High voltage', group: 'hazard' },
  { id: 'LASER', name: 'Laser beam hazard', group: 'hazard' },
  { id: 'LOW_TEMP', name: 'Low temperature', group: 'hazard' },
  { id: 'TOXIC_SIGN', name: 'Toxic / poison', group: 'hazard' },
  { id: 'UV_LIGHT', name: 'UV light', group: 'hazard' },
  { id: 'HOT_SURFACE', name: 'Hot surface', group: 'hazard' },
  { id: 'CHEMICAL', name: 'Chemical hazard', group: 'hazard' },
  { id: 'IRRITANT', name: 'Irritant', group: 'hazard' },
  { id: 'MAGNETIC', name: 'Strong magnet', group: 'hazard' },
  { id: 'SHARP', name: 'Sharp object', group: 'hazard' },
  { id: 'SLIPPERY', name: 'Slippery floor', group: 'hazard' },
  { id: 'CRUSH', name: 'Crush / pinch', group: 'hazard' },
  // —— Physical safety (ICI) ——
  { id: 'MASK', name: 'Breathing mask', group: 'physical' },
  { id: 'EYEWASH', name: 'Eyewash station', group: 'physical' },
  { id: 'GLASSES', name: 'Eye protection', group: 'physical' },
  { id: 'FACE_SHIELD', name: 'Face shield', group: 'physical' },
  { id: 'FIRST_AID', name: 'First aid station', group: 'physical' },
  { id: 'SAFETY_SHOWER', name: 'Safety shower', group: 'physical' },
  { id: 'NO_FOOD', name: 'Food & drink prohibited', group: 'physical' },
  { id: 'GLOVES', name: 'Gloves required', group: 'physical' },
  { id: 'NO_PACEMAKER', name: 'No pacemakers / implants', group: 'physical' },
  { id: 'EAR_PROTECTION', name: 'Hearing protection', group: 'physical' },
  { id: 'HARD_HAT', name: 'Hard hat required', group: 'physical' },
  { id: 'SAFETY_BOOTS', name: 'Safety footwear', group: 'physical' },
  { id: 'LAB_COAT', name: 'Lab coat required', group: 'physical' },
  { id: 'WASH_HANDS', name: 'Wash hands', group: 'physical' },
  { id: 'EXIT', name: 'Emergency exit', group: 'physical' },
  { id: 'ASSEMBLY', name: 'Assembly point', group: 'physical' },
  { id: 'EMERGENCY_PHONE', name: 'Emergency phone', group: 'physical' },
  { id: 'MANDATORY', name: 'Mandatory action', group: 'physical' },
  { id: 'PROHIBITED', name: 'Prohibited', group: 'physical' },
  // —— Radiation (ICI) ——
  { id: 'RADIATION', name: 'Ionizing radiation', group: 'radiation' },
  { id: 'NON_IONIZING', name: 'Non-ionizing radiation', group: 'radiation' },
  { id: 'OPTICAL_RADIATION', name: 'Optical radiation', group: 'radiation' },
  { id: 'XRAY', name: 'X-ray', group: 'radiation' },
  { id: 'LASER', name: 'Laser radiation', group: 'radiation' },
  // Packaging
  { id: 'FRAGILE', name: 'Fragile', group: 'packaging' },
  { id: 'THIS_WAY_UP', name: 'This way up', group: 'packaging' },
  { id: 'KEEP_DRY', name: 'Keep dry', group: 'packaging' },
  { id: 'DO_NOT_STACK', name: 'Do not stack', group: 'packaging' },
  { id: 'RECYCLE', name: 'Recycle', group: 'packaging' },
  { id: 'FOOD_SAFE', name: 'Food safe', group: 'packaging' },
  { id: 'HANDLE_CARE', name: 'Handle with care', group: 'packaging' },
  { id: 'BATTERY', name: 'Battery', group: 'packaging' },
  { id: 'TEMPERATURE', name: 'Temperature control', group: 'packaging' },
  { id: 'ESD', name: 'ESD sensitive', group: 'packaging' },
  // Marks
  { id: 'INFO', name: 'Information', group: 'marks' },
  { id: 'CHECK', name: 'Check', group: 'marks' },
  { id: 'CROSS', name: 'Cross', group: 'marks' },
  { id: 'STAR', name: 'Star', group: 'marks' },
  { id: 'ARROW_UP', name: 'Arrow up', group: 'marks' },
  { id: 'ARROW_DOWN', name: 'Arrow down', group: 'marks' },
  { id: 'ARROW_LEFT', name: 'Arrow left', group: 'marks' },
  { id: 'ARROW_RIGHT', name: 'Arrow right', group: 'marks' },
  { id: 'CE', name: 'CE mark', group: 'marks' },
  { id: 'ROHS', name: 'RoHS', group: 'marks' },
  { id: 'QR_HINT', name: 'Scan / QR', group: 'marks' },
  { id: 'LOCK', name: 'Lock', group: 'marks' },
  { id: 'UNLOCK', name: 'Unlock', group: 'marks' },
  { id: 'WRENCH', name: 'Service', group: 'marks' },
  { id: 'GEAR', name: 'Settings / gear', group: 'marks' },
]

export const LABEL_SYMBOL_GROUPS: {
  id: LabelSymbolGroup | 'safety'
  label: string
}[] = [
  { id: 'safety', label: 'Safety' },
  { id: 'fire', label: 'Fire' },
  { id: 'hazard', label: 'Hazard' },
  { id: 'physical', label: 'Physical' },
  { id: 'radiation', label: 'Radiation' },
  { id: 'ghs', label: 'GHS' },
  { id: 'packaging', label: 'Packaging' },
  { id: 'marks', label: 'Marks' },
]

function svgShell(inner: string): string {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" fill="white"/>
  ${inner}
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function shopSymbolSvg(id: ShopSymbolId): string {
  switch (id) {
    case 'WARN':
      return warningTriangleSvgDataUrl()
    case 'PROHIBITED':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#111" stroke-width="8"/>
        <line x1="30" y1="30" x2="98" y2="98" stroke="#111" stroke-width="10" stroke-linecap="round"/>
      `)
    case 'MANDATORY':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="#1a5fb4"/>
        <text x="64" y="82" text-anchor="middle" font-family="Arial,sans-serif" font-size="56" font-weight="700" fill="#fff">!</text>
      `)
    case 'BIOHAZARD':
      return svgShell(`
        <circle cx="64" cy="64" r="54" fill="#fff" stroke="#111" stroke-width="3"/>
        <circle cx="64" cy="64" r="8" fill="#111"/>
        <path fill="#111" d="M64 36c14 10 18 28 10 42-8 0-12-8-12-18 0-10 2-16 2-24zm0 0c-14 10-18 28-10 42 8 0 12-8 12-18 0-10-2-16-2-24z"/>
        <path fill="#111" transform="rotate(120 64 64)" d="M64 36c14 10 18 28 10 42-8 0-12-8-12-18 0-10 2-16 2-24zm0 0c-14 10-18 28-10 42 8 0 12-8 12-18 0-10-2-16-2-24z"/>
        <path fill="#111" transform="rotate(240 64 64)" d="M64 36c14 10 18 28 10 42-8 0-12-8-12-18 0-10 2-16 2-24zm0 0c-14 10-18 28-10 42 8 0 12-8 12-18 0-10-2-16-2-24z"/>
      `)
    case 'RADIATION':
      return svgShell(`
        <circle cx="64" cy="64" r="54" fill="#f6c90e"/>
        <circle cx="64" cy="64" r="10" fill="#111"/>
        <path d="M64 18 A46 46 0 0 1 104 64 L78 64 A16 16 0 0 0 64 48 Z" fill="#111"/>
        <path d="M64 18 A46 46 0 0 0 24 64 L50 64 A16 16 0 0 1 64 48 Z" fill="#111"/>
        <path d="M24 64 A46 46 0 0 0 104 64 L78 78 A16 16 0 0 1 50 78 Z" fill="#111"/>
      `)
    case 'NON_IONIZING':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M40 64c0-14 10-24 24-24s24 10 24 24" fill="none" stroke="#111" stroke-width="5"/>
        <path d="M48 64c0-9 7-16 16-16s16 7 16 16" fill="none" stroke="#111" stroke-width="5"/>
        <circle cx="64" cy="64" r="6" fill="#111"/>
        <path d="M64 40 V28 M64 100 V88 M40 64 H28 M100 64 H88" stroke="#111" stroke-width="4" stroke-linecap="round"/>
      `)
    case 'OPTICAL_RADIATION':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <circle cx="64" cy="70" r="14" fill="none" stroke="#111" stroke-width="5"/>
        <path d="M64 48 V40 M50 56 L44 50 M78 56 L84 50 M50 84 L44 90 M78 84 L84 90" stroke="#111" stroke-width="4" stroke-linecap="round"/>
      `)
    case 'XRAY':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#111" stroke-width="6"/>
        <text x="64" y="74" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#111">X</text>
        <path d="M64 28 L72 48 L64 44 L56 48 Z M64 100 L56 80 L64 84 L72 80 Z" fill="#111"/>
      `)
    case 'HIGH_VOLTAGE':
      return svgShell(`
        <path d="M64 12 L116 110 H12 Z" fill="#fff" stroke="#111" stroke-width="8" stroke-linejoin="round"/>
        <path d="M70 48 L52 72 h14 L58 96 l22-32 H66 z" fill="#111"/>
      `)
    case 'HOT_SURFACE':
      return svgShell(`
        <rect x="28" y="70" width="72" height="28" rx="4" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M40 70 V48 M52 70 V40 M64 70 V48 M76 70 V40 M88 70 V48" stroke="#111" stroke-width="5" stroke-linecap="round"/>
      `)
    case 'LASER':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="8" stroke-linejoin="round"/>
        <path d="M40 88 H88 M48 78 H80 M56 68 H72" stroke="#111" stroke-width="4"/>
        <circle cx="64" cy="52" r="6" fill="#111"/>
      `)
    case 'UV_LIGHT':
      return svgShell(`
        <circle cx="64" cy="58" r="22" fill="#111"/>
        <path d="M64 22 V12 M64 104 V94 M28 58 H18 M110 58 H100 M38 32 L30 24 M90 32 L98 24 M38 84 L30 92 M90 84 L98 92" stroke="#111" stroke-width="5" stroke-linecap="round"/>
        <text x="64" y="118" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" font-weight="700" fill="#111">UV</text>
      `)
    case 'LOW_TEMP':
      return svgShell(`
        <path d="M64 16 L72 40 H92 L76 56 L84 80 L64 66 L44 80 L52 56 L36 40 H56 Z" fill="none" stroke="#111" stroke-width="5"/>
        <path d="M64 50 V100 M50 70 H78 M54 86 H74" stroke="#111" stroke-width="5" stroke-linecap="round"/>
      `)
    case 'NO_SMOKING':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#c8102e" stroke-width="8"/>
        <line x1="30" y1="30" x2="98" y2="98" stroke="#c8102e" stroke-width="8" stroke-linecap="round"/>
        <rect x="34" y="58" width="44" height="10" rx="2" fill="#111"/>
        <path d="M78 52c6-2 12-8 14-16" fill="none" stroke="#111" stroke-width="4"/>
      `)
    case 'NO_OPEN_FLAMES':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#c8102e" stroke-width="8"/>
        <path d="M64 30c8 12 4 22-2 30 10 0 18 10 18 20 0 14-12 24-28 24S24 94 24 80c0-8 6-16 14-20-2-8 4-18 26-30z" fill="#111"/>
        <line x1="28" y1="28" x2="100" y2="100" stroke="#c8102e" stroke-width="8" stroke-linecap="round"/>
      `)
    case 'FIRE_EXTINGUISHER':
      return svgShell(`
        <rect x="48" y="40" width="32" height="64" rx="6" fill="#111"/>
        <rect x="54" y="28" width="12" height="14" fill="#111"/>
        <path d="M66 30 H88 L84 48 H70" fill="#111"/>
        <circle cx="60" cy="22" r="6" fill="#111"/>
        <rect x="56" y="52" width="16" height="8" fill="#fff"/>
      `)
    case 'FIRE_HOSE':
      return svgShell(`
        <rect x="28" y="30" width="72" height="68" rx="6" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="64" cy="64" r="18" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M64 46 V36 M82 64 H92" stroke="#111" stroke-width="5"/>
        <path d="M40 90 Q64 70 88 90" fill="none" stroke="#111" stroke-width="5"/>
      `)
    case 'FIRE_ALARM':
      return svgShell(`
        <rect x="36" y="28" width="56" height="72" rx="8" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="64" cy="58" r="16" fill="#111"/>
        <rect x="54" y="78" width="20" height="10" fill="#111"/>
        <path d="M48 40 H80" stroke="#111" stroke-width="4"/>
      `)
    case 'FLAMMABLE_SIGN':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <path d="M64 40c8 12 4 20-2 28 10 0 16 8 16 18 0 12-10 20-24 20S30 98 30 86c0-8 5-14 12-18-2-8 4-16 22-28z" fill="#111"/>
      `)
    case 'OXIDIZER_SIGN':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <circle cx="64" cy="88" r="14" fill="none" stroke="#111" stroke-width="5"/>
        <path d="M64 36c6 10 4 16 0 22 8 0 14 6 14 14 0 10-8 16-18 16s-18-6-18-16c0-6 4-10 10-14-2-6 2-12 12-22z" fill="#111"/>
      `)
    case 'FIRE':
      return svgShell(`
        <path d="M64 18c10 16 4 28-2 38 14 2 24 14 24 28 0 18-16 32-34 32S18 102 18 84c0-12 8-22 18-28-4-12 6-26 28-38z" fill="#111"/>
      `)
    case 'CORROSIVE_SIGN':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <g transform="rotate(-20 44 48)"><rect x="38" y="36" width="10" height="8"/><path d="M36 44 h14 l6 22 h-26 z" fill="#111"/></g>
        <g transform="rotate(20 84 48)"><rect x="78" y="36" width="10" height="8"/><path d="M76 44 h14 l6 22 h-26 z" fill="#111"/></g>
        <rect x="30" y="88" width="36" height="8" fill="#111"/>
        <path d="M78 86c8 0 16 4 18 12h-10c-1-3-4-5-8-5v14h-8v-9h-4v9h-8v-16c0-5 6-10 20-10z" fill="#111"/>
      `)
    case 'EXPLOSIVE_SIGN':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <circle cx="64" cy="72" r="14" fill="#111"/>
        <path d="M64 40 L70 58 H58 Z M88 56 L78 68 L84 62 M40 56 L50 68 L44 62 M96 80 L78 78 M32 80 L50 78 M64 100 L70 84 H58 Z" fill="#111"/>
      `)
    case 'HEALTH_SIGN':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <circle cx="64" cy="48" r="8" fill="#111"/>
        <path d="M48 58 H80 V96 H48 Z" fill="#111"/>
        <path fill="#fff" d="M64 62 L67 70 L76 70 L69 76 L72 86 L64 80 L56 86 L59 76 L52 70 L61 70 Z"/>
      `)
    case 'TOXIC_SIGN':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <circle cx="64" cy="58" r="16" fill="#111"/>
        <circle cx="58" cy="56" r="3" fill="#fff"/>
        <circle cx="70" cy="56" r="3" fill="#fff"/>
        <path d="M58 66 H70 L66 72 H62 Z" fill="#fff"/>
        <g transform="rotate(-35 64 88)"><rect x="40" y="84" width="48" height="7" rx="3" fill="#111"/></g>
        <g transform="rotate(35 64 88)"><rect x="40" y="84" width="48" height="7" rx="3" fill="#111"/></g>
      `)
    case 'CHEMICAL':
      return svgShell(`
        <path d="M48 24 H80 V40 L96 96 H32 L48 40 Z" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M44 72 H84" stroke="#111" stroke-width="5"/>
        <circle cx="56" cy="84" r="3" fill="#111"/>
        <circle cx="72" cy="80" r="3" fill="#111"/>
      `)
    case 'IRRITANT':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <rect x="58" y="44" width="12" height="36" rx="2" fill="#111"/>
        <circle cx="64" cy="96" r="8" fill="#111"/>
      `)
    case 'MAGNETIC':
      return svgShell(`
        <path d="M40 28 H56 V70 C56 86 72 86 72 70 V28 H88 V70 C88 100 40 100 40 70 Z" fill="none" stroke="#111" stroke-width="7"/>
        <rect x="40" y="28" width="16" height="14" fill="#c8102e"/>
        <rect x="72" y="28" width="16" height="14" fill="#1a5fb4"/>
      `)
    case 'SHARP':
      return svgShell(`
        <path d="M64 16 L72 70 H56 Z" fill="#111"/>
        <rect x="50" y="70" width="28" height="36" rx="4" fill="#111"/>
      `)
    case 'SLIPPERY':
      return svgShell(`
        <path d="M64 14 L118 112 H10 Z" fill="#fff" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <circle cx="52" cy="58" r="6" fill="#111"/>
        <path d="M52 64 L60 78 L48 96 M60 78 L76 70 L88 96" fill="none" stroke="#111" stroke-width="5" stroke-linecap="round"/>
        <path d="M36 100 Q64 88 96 100" fill="none" stroke="#111" stroke-width="4"/>
      `)
    case 'CRUSH':
      return svgShell(`
        <rect x="24" y="24" width="80" height="16" fill="#111"/>
        <rect x="24" y="88" width="80" height="16" fill="#111"/>
        <path d="M40 48 L64 72 L88 48 M40 80 L64 56 L88 80" fill="none" stroke="#111" stroke-width="6" stroke-linecap="round"/>
      `)
    case 'FIRST_AID':
      return svgShell(`
        <rect x="20" y="20" width="88" height="88" rx="8" fill="#fff" stroke="#111" stroke-width="5"/>
        <rect x="54" y="34" width="20" height="60" fill="#c8102e"/>
        <rect x="34" y="54" width="60" height="20" fill="#c8102e"/>
      `)
    case 'SAFETY_SHOWER':
      return svgShell(`
        <path d="M40 24 H88 V40 H72 V56" stroke="#111" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M56 56 H88" stroke="#111" stroke-width="6"/>
        <path d="M60 64 L52 96 M72 64 L72 96 M84 64 L92 96" stroke="#1a5fb4" stroke-width="4" stroke-linecap="round"/>
        <circle cx="48" cy="40" r="5" fill="#111"/>
      `)
    case 'EYEWASH':
      return svgShell(`
        <path d="M32 48 H96 V72 C96 88 80 96 64 96 S32 88 32 72 Z" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="50" cy="64" r="8" fill="none" stroke="#111" stroke-width="4"/>
        <circle cx="78" cy="64" r="8" fill="none" stroke="#111" stroke-width="4"/>
        <path d="M50 40 V52 M78 40 V52" stroke="#1a5fb4" stroke-width="4"/>
        <path d="M44 32 H56 M72 32 H84" stroke="#111" stroke-width="4"/>
      `)
    case 'FACE_SHIELD':
      return svgShell(`
        <ellipse cx="64" cy="70" rx="36" ry="40" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M30 48 Q64 28 98 48" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="50" cy="64" r="5" fill="#111"/>
        <circle cx="78" cy="64" r="5" fill="#111"/>
      `)
    case 'NO_PACEMAKER':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#c8102e" stroke-width="8"/>
        <line x1="30" y1="30" x2="98" y2="98" stroke="#c8102e" stroke-width="8" stroke-linecap="round"/>
        <path d="M40 64 H52 L58 48 L68 80 L74 64 H88" fill="none" stroke="#111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      `)
    case 'HARD_HAT':
      return svgShell(`
        <path d="M28 72 H100 L92 56 C88 40 76 32 64 32 S40 40 36 56 Z" fill="#111"/>
        <rect x="24" y="72" width="80" height="12" rx="3" fill="#111"/>
        <rect x="58" y="40" width="12" height="20" fill="#fff" opacity="0.35"/>
      `)
    case 'SAFETY_BOOTS':
      return svgShell(`
        <path d="M36 40 H60 V78 H40 L28 90 H20 V78 Z" fill="#111"/>
        <path d="M68 40 H92 V78 H100 L112 90 H88 V78 H68 Z" fill="#111"/>
      `)
    case 'LAB_COAT':
      return svgShell(`
        <path d="M44 28 L64 36 L84 28 L96 48 V104 H72 V68 L64 76 L56 68 V104 H32 V48 Z" fill="none" stroke="#111" stroke-width="6" stroke-linejoin="round"/>
        <circle cx="64" cy="52" r="3" fill="#111"/>
        <circle cx="64" cy="64" r="3" fill="#111"/>
      `)
    case 'WASH_HANDS':
      return svgShell(`
        <path d="M40 88c0-20 10-36 24-36s24 16 24 36" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M48 40c4-12 12-16 16-16s12 4 16 16" fill="none" stroke="#1a5fb4" stroke-width="5"/>
        <path d="M36 56c8-4 16-4 28 0 M92 56c-8-4-16-4-28 0" stroke="#1a5fb4" stroke-width="4"/>
        <rect x="52" y="88" width="24" height="20" rx="4" fill="#111"/>
      `)
    case 'ASSEMBLY':
      return svgShell(`
        <circle cx="40" cy="40" r="10" fill="#111"/>
        <circle cx="64" cy="36" r="10" fill="#111"/>
        <circle cx="88" cy="40" r="10" fill="#111"/>
        <path d="M28 56 H52 V100 H28 Z M52 52 H76 V100 H52 Z M76 56 H100 V100 H76 Z" fill="#111"/>
      `)
    case 'EMERGENCY_PHONE':
      return svgShell(`
        <rect x="36" y="20" width="56" height="88" rx="10" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="64" cy="64" r="16" fill="none" stroke="#111" stroke-width="5"/>
        <path d="M56 58c4 8 12 12 20 8" fill="none" stroke="#111" stroke-width="4"/>
        <rect x="54" y="92" width="20" height="6" rx="2" fill="#111"/>
      `)
    case 'EXIT':
      return svgShell(`
        <rect x="14" y="36" width="100" height="56" rx="4" fill="#0a7a3e"/>
        <text x="64" y="74" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#fff">EXIT</text>
      `)
    case 'GLOVES':
      return svgShell(`
        <path d="M48 30c0-6 4-10 10-10s10 4 10 10v28h6V36c0-5 4-9 9-9s9 4 9 9v30h4V48c0-4 3-8 8-8s8 4 8 8v40c0 16-12 28-28 28H58c-14 0-26-12-26-28V58c0-6 4-10 10-10h6V30z" fill="#111"/>
      `)
    case 'GLASSES':
      return svgShell(`
        <circle cx="40" cy="64" r="18" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="88" cy="64" r="18" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M58 64 H70 M22 64 H10 M106 64 H118" stroke="#111" stroke-width="6" stroke-linecap="round"/>
      `)
    case 'MASK':
      return svgShell(`
        <path d="M24 56c8-20 28-28 40-28s32 8 40 28v20c0 16-16 28-40 28S24 92 24 76V56z" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M24 60 H12 M104 60 H116" stroke="#111" stroke-width="5" stroke-linecap="round"/>
        <path d="M40 72 H88 M40 84 H88" stroke="#111" stroke-width="4"/>
      `)
    case 'EAR_PROTECTION':
      return svgShell(`
        <path d="M36 40c-10 8-14 22-14 34s4 26 14 34" fill="none" stroke="#111" stroke-width="8" stroke-linecap="round"/>
        <path d="M92 40c10 8 14 22 14 34s-4 26-14 34" fill="none" stroke="#111" stroke-width="8" stroke-linecap="round"/>
        <rect x="22" y="48" width="18" height="40" rx="6" fill="#111"/>
        <rect x="88" y="48" width="18" height="40" rx="6" fill="#111"/>
      `)
    case 'FRAGILE':
      return svgShell(`
        <path d="M44 28 H84 L92 100 H36 Z" fill="none" stroke="#111" stroke-width="6" stroke-linejoin="round"/>
        <path d="M52 48 L64 72 L76 48" fill="none" stroke="#111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      `)
    case 'THIS_WAY_UP':
      return svgShell(`
        <path d="M64 20 L96 56 H76 V108 H52 V56 H32 Z" fill="#111"/>
      `)
    case 'KEEP_DRY':
      return svgShell(`
        <path d="M64 20c18 22 32 38 32 54 0 18-14 32-32 32S32 92 32 74c0-16 14-32 32-54z" fill="none" stroke="#111" stroke-width="6"/>
        <line x1="28" y1="28" x2="100" y2="100" stroke="#111" stroke-width="8" stroke-linecap="round"/>
      `)
    case 'DO_NOT_STACK':
      return svgShell(`
        <rect x="28" y="70" width="72" height="28" fill="none" stroke="#111" stroke-width="6"/>
        <rect x="40" y="42" width="48" height="22" fill="none" stroke="#111" stroke-width="5"/>
        <line x1="30" y1="30" x2="98" y2="98" stroke="#111" stroke-width="8" stroke-linecap="round"/>
      `)
    case 'RECYCLE':
      return svgShell(`
        <path d="M64 22 L84 52 H70 V78 H58 V52 H44 Z" fill="#111"/>
        <path d="M96 70 L66 100 V86 H40 V74 H66 V60 Z" fill="#111" transform="rotate(120 64 64)"/>
        <path d="M32 70 L62 40 V54 H88 V66 H62 V80 Z" fill="#111" transform="rotate(240 64 64)"/>
      `)
    case 'FOOD_SAFE':
      return svgShell(`
        <path d="M40 30c0 20 8 28 8 44 0 10-6 18-16 18" fill="none" stroke="#111" stroke-width="6" stroke-linecap="round"/>
        <path d="M56 28 V96 M68 36c12 0 20 10 20 28S80 96 68 96" fill="none" stroke="#111" stroke-width="6" stroke-linecap="round"/>
        <circle cx="96" cy="40" r="8" fill="#111"/>
      `)
    case 'NO_FOOD':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#111" stroke-width="8"/>
        <line x1="30" y1="30" x2="98" y2="98" stroke="#111" stroke-width="8" stroke-linecap="round"/>
        <path d="M44 56c4-12 12-18 20-18s16 6 20 18" fill="none" stroke="#111" stroke-width="5"/>
        <rect x="58" y="56" width="12" height="28" fill="#111"/>
      `)
    case 'TEMPERATURE':
      return svgShell(`
        <rect x="54" y="18" width="20" height="70" rx="10" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="64" cy="96" r="18" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="64" cy="96" r="8" fill="#111"/>
        <rect x="60" y="48" width="8" height="40" fill="#111"/>
      `)
    case 'HANDLE_CARE':
      return svgShell(`
        <path d="M28 70c8-20 20-30 36-30s28 10 36 30" fill="none" stroke="#111" stroke-width="7" stroke-linecap="round"/>
        <circle cx="44" cy="78" r="10" fill="#111"/>
        <circle cx="84" cy="78" r="10" fill="#111"/>
        <path d="M54 48c4-10 16-10 20 0" fill="none" stroke="#111" stroke-width="5"/>
      `)
    case 'ESD':
      return svgShell(`
        <path d="M64 16 L74 48 H96 L78 68 L88 108 L64 84 L40 108 L50 68 L32 48 H54 Z" fill="#111"/>
      `)
    case 'BATTERY':
      return svgShell(`
        <rect x="24" y="40" width="72" height="48" rx="6" fill="none" stroke="#111" stroke-width="6"/>
        <rect x="96" y="54" width="10" height="20" fill="#111"/>
        <rect x="40" y="52" width="8" height="24" fill="#111"/>
        <rect x="56" y="52" width="8" height="24" fill="#111"/>
        <rect x="72" y="52" width="8" height="24" fill="#111"/>
      `)
    case 'INFO':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#111" stroke-width="8"/>
        <circle cx="64" cy="40" r="7" fill="#111"/>
        <rect x="58" y="56" width="12" height="40" rx="2" fill="#111"/>
      `)
    case 'CHECK':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#111" stroke-width="8"/>
        <path d="M36 66 L56 86 L94 44" fill="none" stroke="#111" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      `)
    case 'CROSS':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#111" stroke-width="8"/>
        <path d="M40 40 L88 88 M88 40 L40 88" stroke="#111" stroke-width="10" stroke-linecap="round"/>
      `)
    case 'STAR':
      return svgShell(`
        <path d="M64 16 L76 48 L110 50 L84 74 L92 108 L64 90 L36 108 L44 74 L18 50 L52 48 Z" fill="#111"/>
      `)
    case 'ARROW_UP':
      return svgShell(`<path d="M64 18 L98 58 H78 V110 H50 V58 H30 Z" fill="#111"/>`)
    case 'ARROW_DOWN':
      return svgShell(`<path d="M64 110 L30 70 H50 V18 H78 V70 H98 Z" fill="#111"/>`)
    case 'ARROW_LEFT':
      return svgShell(`<path d="M18 64 L58 30 V50 H110 V78 H58 V98 Z" fill="#111"/>`)
    case 'ARROW_RIGHT':
      return svgShell(`<path d="M110 64 L70 98 V78 H18 V50 H70 V30 Z" fill="#111"/>`)
    case 'CE':
      return svgShell(`
        <path d="M70 36c-18 0-30 14-30 28s12 28 30 28" fill="none" stroke="#111" stroke-width="10" stroke-linecap="round"/>
        <path d="M102 36c-18 0-30 14-30 28s12 28 30 28" fill="none" stroke="#111" stroke-width="10" stroke-linecap="round"/>
      `)
    case 'ROHS':
      return svgShell(`
        <circle cx="64" cy="64" r="48" fill="none" stroke="#111" stroke-width="6"/>
        <text x="64" y="72" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="700" fill="#111">RoHS</text>
      `)
    case 'QR_HINT':
      return svgShell(`
        <rect x="24" y="24" width="36" height="36" fill="none" stroke="#111" stroke-width="6"/>
        <rect x="68" y="24" width="36" height="36" fill="none" stroke="#111" stroke-width="6"/>
        <rect x="24" y="68" width="36" height="36" fill="none" stroke="#111" stroke-width="6"/>
        <rect x="72" y="72" width="12" height="12" fill="#111"/>
        <rect x="92" y="72" width="12" height="12" fill="#111"/>
        <rect x="72" y="92" width="12" height="12" fill="#111"/>
        <rect x="36" y="36" width="12" height="12" fill="#111"/>
        <rect x="80" y="36" width="12" height="12" fill="#111"/>
        <rect x="36" y="80" width="12" height="12" fill="#111"/>
      `)
    case 'LOCK':
      return svgShell(`
        <rect x="34" y="56" width="60" height="48" rx="6" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M44 56 V44c0-12 8-20 20-20s20 8 20 20v12" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="64" cy="78" r="6" fill="#111"/>
      `)
    case 'UNLOCK':
      return svgShell(`
        <rect x="34" y="56" width="60" height="48" rx="6" fill="none" stroke="#111" stroke-width="6"/>
        <path d="M44 56 V44c0-12 8-20 20-20s20 8 20 20" fill="none" stroke="#111" stroke-width="6"/>
        <circle cx="64" cy="78" r="6" fill="#111"/>
      `)
    case 'WRENCH':
      return svgShell(`
        <path d="M78 28c10 0 18 8 18 18 0 4-1 8-4 11L54 95c-2 2-6 2-8 0l-12-12c-2-2-2-6 0-8l38-38c3-3 7-4 11-4z" fill="none" stroke="#111" stroke-width="7" stroke-linejoin="round"/>
        <circle cx="88" cy="40" r="6" fill="#111"/>
      `)
    case 'GEAR':
      return svgShell(`
        <circle cx="64" cy="64" r="16" fill="none" stroke="#111" stroke-width="8"/>
        <path d="M64 20 v16 M64 92 v16 M20 64 h16 M92 64 h16 M34 34 l12 12 M82 82 l12 12 M94 34 l-12 12 M34 94 l12-12" stroke="#111" stroke-width="8" stroke-linecap="round"/>
      `)
    default:
      return warningTriangleSvgDataUrl()
  }
}

/** Preview src for the picker (`<img>`). */
export function labelSymbolPreviewSrc(id: LabelSymbolId): string {
  if ((GHS_IDS as string[]).includes(id)) {
    return ghsPictogramPublicUrl(id as GhsPictogramId)
  }
  return shopSymbolSvg(id as ShopSymbolId)
}

/** Sync fallback — GHS uses public URL; shop symbols are data URLs. */
export function labelSymbolDataUrl(id: LabelSymbolId): string {
  return labelSymbolPreviewSrc(id)
}

/** Prefer this when placing on the canvas (embeds GHS for portable templates). */
export async function resolveLabelSymbolDataUrl(
  id: LabelSymbolId,
): Promise<string> {
  if ((GHS_IDS as string[]).includes(id)) {
    return resolveGhsPictogramDataUrl(id as GhsPictogramId)
  }
  return shopSymbolSvg(id as ShopSymbolId)
}
