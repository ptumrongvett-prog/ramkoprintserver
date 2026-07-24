import { inchToMm, mmToInch } from './zebraStocks'

export type CustomSizePreset = {
  id: string
  name: string
  /** Width in mm */
  wMm: number
  /** Height in mm */
  hMm: number
  createdAt: number
}

const KEY = 'ramko-custom-size-presets'
const MAX = 40

function clampMm(n: number): number {
  if (!Number.isFinite(n)) return 25.4
  return Math.round(Math.max(1, Math.min(n, 600)) * 1000) / 1000
}

export function normalizeCustomSizeMm(wMm: number, hMm: number): {
  w: number
  h: number
} {
  return { w: clampMm(wMm), h: clampMm(hMm) }
}

export function formatCustomSizeLabel(wMm: number, hMm: number): string {
  const wIn = mmToInch(wMm)
  const hIn = mmToInch(hMm)
  return `${wIn}″ × ${hIn}″ · ${wMm} × ${hMm} mm`
}

export function loadCustomSizePresets(): CustomSizePreset[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as CustomSizePreset[]
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (p) =>
          p &&
          typeof p.id === 'string' &&
          typeof p.wMm === 'number' &&
          typeof p.hMm === 'number',
      )
      .slice(0, MAX)
  } catch {
    return []
  }
}

function saveAll(presets: CustomSizePreset[]) {
  localStorage.setItem(KEY, JSON.stringify(presets.slice(0, MAX)))
}

export function upsertCustomSizePreset(input: {
  name: string
  wMm: number
  hMm: number
}): CustomSizePreset {
  const size = normalizeCustomSizeMm(input.wMm, input.hMm)
  const name =
    input.name.trim() ||
    `Custom ${mmToInch(size.w)}×${mmToInch(size.h)}″`
  const existing = loadCustomSizePresets()
  const match = existing.find(
    (p) =>
      Math.abs(p.wMm - size.w) < 0.05 && Math.abs(p.hMm - size.h) < 0.05,
  )
  if (match) {
    const next = {
      ...match,
      name,
      wMm: size.w,
      hMm: size.h,
      createdAt: Date.now(),
    }
    saveAll([next, ...existing.filter((p) => p.id !== match.id)])
    return next
  }
  const preset: CustomSizePreset = {
    id: `custom-${Date.now().toString(36)}`,
    name,
    wMm: size.w,
    hMm: size.h,
    createdAt: Date.now(),
  }
  saveAll([preset, ...existing])
  return preset
}

export function removeCustomSizePreset(id: string) {
  saveAll(loadCustomSizePresets().filter((p) => p.id !== id))
}

export function sizeFromInches(wIn: number, hIn: number): {
  w: number
  h: number
} {
  return normalizeCustomSizeMm(inchToMm(wIn), inchToMm(hIn))
}
