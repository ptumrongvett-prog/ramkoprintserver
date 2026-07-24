/**
 * Resolve official driver / support pages for catalog printers.
 * We never ship vendor .exe packs — only deep links + OS spooler discovery.
 */

import { ZEBRA_MODEL_DRIVER_PAGES, ZEBRA_SETUP } from './zebraSetup'
import type { ThermalPrinterProfile } from './thermalPrinters'

/** Brand → hub page when no model-specific URL exists. */
const BRAND_DRIVER_HUB: Record<string, string> = {
  Zebra: ZEBRA_SETUP.driversPage,
  TSC: 'https://www.tscprinters.com/EN/support',
  Godex: 'https://www.godexintl.com/EN/support',
  SATO: 'https://www.satoamerica.com/support',
  Brother: 'https://support.brother.com/',
  Datamax: 'https://www.honeywellaidc.com/support',
}

function normalizeModel(s: string): string {
  return s
    .toLowerCase()
    .replace(/series|\(.*?\)/g, '')
    .replace(/[^a-z0-9]/g, '')
}

/** Best official driver page for a catalog / custom printer. */
export function driverPageForPrinter(
  printer: Pick<ThermalPrinterProfile, 'brand' | 'model'> & {
    driverUrl?: string
  },
): { href: string; label: string } {
  if (printer.driverUrl) {
    return { href: printer.driverUrl, label: `${printer.model} driver page` }
  }

  if (printer.brand === 'Zebra') {
    const want = normalizeModel(printer.model)
    const exact = ZEBRA_MODEL_DRIVER_PAGES.find(
      (m) => normalizeModel(m.model) === want,
    )
    if (exact) {
      return { href: exact.href, label: `${exact.model} support` }
    }
    const partial = ZEBRA_MODEL_DRIVER_PAGES.find((m) => {
      const n = normalizeModel(m.model)
      return n.includes(want) || want.includes(n)
    })
    if (partial) {
      return { href: partial.href, label: `${partial.model} support` }
    }
    // ZD620 catalog → ZD620d page
    if (want.startsWith('zd620')) {
      return {
        href: 'https://www.zebra.com/us/en/support-downloads/printers/desktop/zd620d.html',
        label: 'ZD620d support',
      }
    }
    if (want.startsWith('zq620') || want.startsWith('zq6')) {
      return {
        href: 'https://www.zebra.com/us/en/support-downloads/printers/mobile/zq600.html',
        label: 'ZQ600 series support',
      }
    }
    return {
      href: ZEBRA_SETUP.setupShort,
      label: 'Zebra Nucleus / drivers',
    }
  }

  const hub = BRAND_DRIVER_HUB[printer.brand]
  if (hub) {
    return { href: hub, label: `${printer.brand} driver support` }
  }

  return {
    href: ZEBRA_SETUP.driversPage,
    label: 'Printer drivers hub',
  }
}

export function openDriverPage(href: string) {
  window.open(href, '_blank', 'noopener,noreferrer')
}
