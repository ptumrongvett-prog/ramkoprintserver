export type RamkoTheme = 'light' | 'brand'

const THEME_KEY = 'ramko-theme'
const THEMES = new Set<RamkoTheme>(['light', 'brand'])
const DEFAULT_THEME: RamkoTheme = 'brand'

function resolveTheme(raw: string | null | undefined): RamkoTheme {
  if (raw === 'light' || raw === 'brand') return raw
  // Legacy `dark` (and anything else) → brand
  return DEFAULT_THEME
}

export function initTheme(): RamkoTheme {
  const root = document.documentElement
  ;[
    'ramko-accent',
    'ramko-density',
    'ramko-density-v1',
    'graphite-theme',
    'graphite-accent',
    'graphite-density',
  ].forEach((k) => localStorage.removeItem(k))

  const saved = localStorage.getItem(THEME_KEY)
  const theme = resolveTheme(saved)

  // Persist migration away from removed `dark` (or invalid values)
  if (saved !== theme) {
    localStorage.setItem(THEME_KEY, theme)
  }

  root.dataset.theme = theme
  root.dataset.ui = 'ramko'
  // data-ui-version is owned by index.html for deploy cache-busting — do not clobber it.
  return theme
}

export function setTheme(next: RamkoTheme) {
  if (!THEMES.has(next)) return
  const root = document.documentElement
  root.classList.add('theme-transition')
  root.dataset.theme = next
  localStorage.setItem(THEME_KEY, next)
  window.setTimeout(() => root.classList.remove('theme-transition'), 250)
}

export function getTheme(): RamkoTheme {
  const t = document.documentElement.dataset.theme
  return resolveTheme(t)
}

/** Resolve a CSS custom property to a concrete color for canvas libs. */
export function tokenColor(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}
