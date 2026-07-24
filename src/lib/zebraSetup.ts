/** Zebra driver / Browser Print setup links and checklist. */

export const ZEBRA_SETUP = {
  /** Dedicated Printer Drivers landing page */
  driversPage:
    'https://www.zebra.com/us/en/support-downloads/printers/printer-drivers.html',
  driversOsFirmware:
    'https://www.zebra.com/us/en/support-downloads/drivers-operating-systems-firmware.html',
  /** Nucleus Connector (includes Windows drivers; formerly Zebra Setup Utilities) */
  setupUtilities:
    'https://www.zebra.com/us/en/support-downloads/software/printer-software/zebra-nucleus-connector.html',
  setupShort: 'https://www.zebra.com/setup',
  browserPrint:
    'https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html',
  zebraDesigner3:
    'https://www.zebra.com/us/en/support-downloads/software/printer-software/zebra-designer-3-downloads.html',
  zebraDesignerProduct:
    'https://www.zebra.com/us/en/software/printer-software/zebradesigner.html',
  printerApplicationSoftware:
    'https://www.zebra.com/us/en/software/printer-software.html',
  licenseReset: 'https://supportcommunity.zebra.com/s/license-reset',
  installHowTo: 'https://support.zebra.com/article/000027281',
  designerDriverNote:
    'Install Nucleus Connector / ZDesigner Windows driver for your model (ZT510, ZT411, ZD421, …). Prefer ZPL mode. Driver .exe files are EULA-gated on zebra.com — not redistributable here.',
} as const

/** Support pages — Downloads → Driver (desktop + industrial from Zebra hub). */
export const ZEBRA_MODEL_DRIVER_PAGES: { model: string; href: string }[] = [
  // First-class industrial (shop default)
  {
    model: 'ZT510',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt510.html',
  },
  {
    model: 'ZT411',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt411.html',
  },
  // Desktop / mobile (Ramko catalog)
  {
    model: 'ZD421',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/desktop/zd421.html',
  },
  {
    model: 'ZD620d',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/desktop/zd620d.html',
  },
  {
    model: 'ZD620t',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/desktop/zd620t.html',
  },
  {
    model: 'GK420d',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/desktop/gk420d.html',
  },
  {
    model: 'GC420t',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/desktop/gc420t.html',
  },
  {
    model: 'ZQ600 series (ZQ620)',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/mobile/zq600.html',
  },
  // Other industrial
  {
    model: '220Xi4',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/220xi4.html',
  },
  {
    model: 'ZT111',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt111.html',
  },
  {
    model: 'ZT220',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt220.html',
  },
  {
    model: 'ZT230',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt230.html',
  },
  {
    model: 'ZT231',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt231.html',
  },
  {
    model: 'ZT411 Linerless',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt411-linerless.html',
  },
  {
    model: 'ZT421',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt421.html',
  },
  {
    model: 'ZT610',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt610.html',
  },
  {
    model: 'ZT620',
    href: 'https://www.zebra.com/us/en/support-downloads/printers/industrial/zt620.html',
  },
]

/** Software buttons from the Printers Support “Software Related” strip. */
export const ZEBRA_SOFTWARE_LINKS: { name: string; href: string; alt?: string }[] =
  [
    {
      name: 'Printer Drivers',
      href: ZEBRA_SETUP.driversPage,
      alt: ZEBRA_SETUP.driversOsFirmware,
    },
    {
      name: 'Nucleus Connector',
      href: ZEBRA_SETUP.setupShort,
      alt: ZEBRA_SETUP.setupUtilities,
    },
    {
      name: 'ZebraDesigner 3',
      href: ZEBRA_SETUP.zebraDesigner3,
      alt: ZEBRA_SETUP.zebraDesignerProduct,
    },
    {
      name: 'Printer Application Software',
      href: ZEBRA_SETUP.printerApplicationSoftware,
    },
    {
      name: 'License Reset',
      href: ZEBRA_SETUP.licenseReset,
    },
    {
      name: 'Browser Print',
      href: ZEBRA_SETUP.browserPrint,
    },
  ]

export type ZebraSetupStep = {
  id: string
  title: string
  detail: string
  href?: string
}

export const ZEBRA_SETUP_STEPS: ZebraSetupStep[] = [
  {
    id: 'download',
    title: '1. Install Zebra drivers',
    detail:
      'Download Nucleus Connector / ZDesigner (Windows) from zebra.com/setup — accept the EULA, then add the printer in Windows Settings → Printers (or macOS Printers + CUPS ZPL).',
    href: ZEBRA_SETUP.setupShort,
  },
  {
    id: 'zpl',
    title: '2. Set language to ZPL',
    detail:
      'In Nucleus Connector / printer web page, set printer language to ZPL II (not EPL-only). Ramko emits ZPL.',
  },
  {
    id: 'browser',
    title: '3. (Web) Install Browser Print',
    detail:
      'For Chrome/Edge without the desktop app, install Zebra Browser Print and keep the agent running.',
    href: ZEBRA_SETUP.browserPrint,
  },
  {
    id: 'os',
    title: '4. (Desktop) Use OS driver path',
    detail:
      'In Ramko desktop (npm run tauri:dev) → Data & Print → How to print → “Installed OS / Zebra driver”, Refresh OS printers, pick ZT510 / ZDesigner queue, then Print.',
  },
  {
    id: 'network',
    title: '5. Or use network :9100',
    detail:
      'If the Zebra is on LAN, set Connection → Network IP and port 9100 (no Windows driver required).',
  },
]
