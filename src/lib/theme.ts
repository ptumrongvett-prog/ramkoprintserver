export type RamkoTheme = 'dark' | 'light' | 'brand'

const THEME_KEY = 'ramko-theme'
const THEMES = new Set<RamkoTheme>(['dark', 'light', 'brand'])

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
  const osLight = window.matchMedia('(prefers-color-scheme: light)').matches
  const theme: RamkoTheme = THEMES.has(saved as RamkoTheme)
    ? (saved as RamkoTheme)
    : osLight
      ? 'light'
      : 'dark'

  root.dataset.theme = theme
  root.dataset.ui = 'ramko'
  root.dataset.uiVersion = '1'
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
  return THEMES.has(t as RamkoTheme) ? (t as RamkoTheme) : 'dark'
}

/** Resolve a CSS custom property to a concrete color for canvas libs. */
export function tokenColor(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}
