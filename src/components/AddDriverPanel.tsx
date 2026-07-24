import { useMemo, useState } from 'react'
import { driverPageForPrinter, openDriverPage } from '../lib/driverLinks'
import {
  addCustomPrinter,
  allPrinters,
  removeCustomPrinter,
  type ThermalPrinterProfile,
} from '../lib/thermalPrinters'
import { ZEBRA_MODEL_DRIVER_PAGES, ZEBRA_SETUP } from '../lib/zebraSetup'
import type { PrinterLanguage } from '../lib/printerProfile'
import { isTauri } from '../lib/print'

type Props = {
  selectedId: string
  onSelectPrinter: (p: ThermalPrinterProfile) => void
  osPrinters: string[]
  osPrinterName: string
  onOsPrinterName: (name: string) => void
  onRefreshOsPrinters: () => void
  onStatus: (msg: string) => void
}

export function AddDriverPanel({
  selectedId,
  onSelectPrinter,
  osPrinters,
  osPrinterName,
  onOsPrinterName,
  onRefreshOsPrinters,
  onStatus,
}: Props) {
  const [query, setQuery] = useState('')
  const [listTick, setListTick] = useState(0)
  const [showAdd, setShowAdd] = useState(false)
  const [brand, setBrand] = useState('Zebra')
  const [model, setModel] = useState('')
  const [language, setLanguage] = useState<PrinterLanguage>('zpl')
  const [dpi, setDpi] = useState<203 | 300 | 600>(203)
  const [driverUrl, setDriverUrl] = useState('')

  const printers = useMemo(() => allPrinters(), [showAdd, selectedId, listTick])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      // Surface popular first (ZT510 leads the catalog) then fill to 24.
      const popular = printers.filter((p) => p.popular || p.custom)
      const rest = printers.filter((p) => !p.popular && !p.custom)
      return [...popular, ...rest].slice(0, 24)
    }
    return printers.filter(
      (p) =>
        p.brand.toLowerCase().includes(q) ||
        p.model.toLowerCase().includes(q) ||
        p.id.includes(q),
    )
  }, [printers, query])

  const selected =
    printers.find((p) => p.id === selectedId) ?? printers[0] ?? null
  const driver = selected ? driverPageForPrinter(selected) : null

  function pickAndOpenDriver(p: ThermalPrinterProfile) {
    onSelectPrinter(p)
    const page = driverPageForPrinter(p)
    openDriverPage(page.href)
    onStatus(`Selected ${p.brand} ${p.model} — opened ${page.label}`)
  }

  function addMine() {
    if (!model.trim()) {
      onStatus('Enter a model name')
      return
    }
    const p = addCustomPrinter({
      brand,
      model,
      language,
      dpi,
      driverUrl: driverUrl || undefined,
    })
    onSelectPrinter(p)
    setShowAdd(false)
    setModel('')
    setDriverUrl('')
    setListTick((t) => t + 1)
    if (p.driverUrl) {
      openDriverPage(p.driverUrl)
      onStatus(`Added ${p.brand} ${p.model} — opened your driver link`)
    } else {
      const page = driverPageForPrinter(p)
      openDriverPage(page.href)
      onStatus(`Added ${p.brand} ${p.model} — opened ${page.label}`)
    }
  }

  return (
    <div className="add-driver-panel">
      <h2>Add drivers</h2>
      <p className="hint">
        Three clicks: pick a printer → download official driver → refresh OS list.
        Ramko does not install vendor .exe files for you (Zebra EULA).
      </p>

      <div className="add-driver-steps">
        <div className="add-driver-step">
          <span className="add-driver-step-n">1</span>
          <div>
            <strong>Get Windows drivers (all Zebra)</strong>
            <p className="hint">
              Nucleus Connector includes ZDesigner — install once, then add models.
            </p>
            <div className="stack-btns">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  openDriverPage(ZEBRA_SETUP.setupShort)
                  onStatus('Opened zebra.com/setup — Accept EULA to download')
                }}
              >
                Download Nucleus / Zebra drivers
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  openDriverPage(ZEBRA_SETUP.browserPrint)
                  onStatus('Opened Browser Print download')
                }}
              >
                Browser Print
              </button>
            </div>
          </div>
        </div>

        <div className="add-driver-step">
          <span className="add-driver-step-n">2</span>
          <div>
            <strong>Driver for your model</strong>
            <label className="field-stack">
              Search printers
              <input
                className="input"
                type="search"
                placeholder="ZT510, ZT411, ZD421…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="driver-pick-list">
              {filtered.map((p) => {
                const active = p.id === selectedId
                return (
                  <div
                    key={p.id}
                    className={`driver-pick-row${active ? ' is-active' : ''}`}
                  >
                    <button
                      type="button"
                      className="driver-pick-main"
                      onClick={() => onSelectPrinter(p)}
                    >
                      <span className="driver-pick-name">
                        {p.brand} {p.model}
                        {p.custom ? ' · mine' : ''}
                      </span>
                      <span className="hint">
                        {String(p.language).toUpperCase()} · {p.dpi} DPI
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      title={driverPageForPrinter(p).href}
                      onClick={() => pickAndOpenDriver(p)}
                    >
                      Get driver
                    </button>
                    {p.custom && (
                      <button
                        type="button"
                        className="btn btn-subtle btn-sm"
                        onClick={() => {
                          removeCustomPrinter(p.id)
                          onStatus(`Removed ${p.model}`)
                          setListTick((t) => t + 1)
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                )
              })}
              {filtered.length === 0 && (
                <p className="hint">No match — add a custom printer below.</p>
              )}
            </div>

            {selected && driver && (
              <p className="hint">
                Selected: <strong>{selected.brand} {selected.model}</strong>
                {' · '}
                <a href={driver.href} target="_blank" rel="noreferrer">
                  {driver.label}
                </a>
              </p>
            )}

            <div className="stack-btns">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setShowAdd((v) => !v)}
              >
                {showAdd ? 'Cancel custom' : '+ Add my printer'}
              </button>
            </div>

            {showAdd && (
              <div className="custom-printer-form">
                <div className="row2">
                  <label className="field-stack">
                    Brand
                    <input
                      className="input"
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      list="driver-brands"
                    />
                    <datalist id="driver-brands">
                      <option value="Zebra" />
                      <option value="TSC" />
                      <option value="Godex" />
                      <option value="SATO" />
                      <option value="Brother" />
                    </datalist>
                  </label>
                  <label className="field-stack">
                    Model
                    <input
                      className="input"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="ZT510"
                    />
                  </label>
                </div>
                <div className="row2">
                  <label className="field-stack">
                    Language
                    <select
                      className="input"
                      value={language}
                      onChange={(e) =>
                        setLanguage(e.target.value as PrinterLanguage)
                      }
                    >
                      <option value="zpl">ZPL</option>
                      <option value="tspl">TSPL</option>
                    </select>
                  </label>
                  <label className="field-stack">
                    DPI
                    <select
                      className="input"
                      value={dpi}
                      onChange={(e) =>
                        setDpi(Number(e.target.value) as 203 | 300 | 600)
                      }
                    >
                      <option value={203}>203</option>
                      <option value={300}>300</option>
                      <option value={600}>600</option>
                    </select>
                  </label>
                </div>
                <label className="field-stack">
                  Driver URL (optional)
                  <input
                    className="input"
                    type="url"
                    value={driverUrl}
                    onChange={(e) => setDriverUrl(e.target.value)}
                    placeholder="https://www.zebra.com/…/zt510.html"
                  />
                </label>
                <p className="hint">
                  Quick Zebra pages:{' '}
                  {ZEBRA_MODEL_DRIVER_PAGES.slice(0, 6).map((m) => (
                    <button
                      key={m.model}
                      type="button"
                      className="linkish"
                      onClick={() => {
                        setBrand('Zebra')
                        setModel(m.model.replace(/ series.*$/i, ''))
                        setDriverUrl(m.href)
                        setLanguage('zpl')
                      }}
                    >
                      {m.model}
                    </button>
                  ))}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={addMine}
                >
                  Save &amp; open driver page
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="add-driver-step">
          <span className="add-driver-step-n">3</span>
          <div>
            <strong>Use installed OS / Zebra printer</strong>
            <p className="hint">
              After the vendor installer finishes, add the printer in the OS, then
              Refresh and pick the queue name (ZT510 / ZDesigner_ZT510 / Zebra
              ZT510). Desktop app required (
              {isTauri() ? 'ready' : 'run npm run tauri:dev — browser cannot list OS printers'}
              ).
            </p>
            {!isTauri() && (
              <p className="hint" role="status">
                OS printer requires the desktop app. A normal browser cannot talk
                to installed drivers — launch <code>npm run tauri:dev</code> or
                the built .app.
              </p>
            )}
            <div className="row2">
              <select
                className="input"
                value={osPrinterName}
                disabled={!isTauri()}
                onChange={(e) => onOsPrinterName(e.target.value)}
              >
                <option value="">— Select printer —</option>
                {osPrinterName &&
                  !osPrinters.includes(osPrinterName) && (
                    <option value={osPrinterName}>
                      {osPrinterName} (not in list)
                    </option>
                  )}
                {osPrinters.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={!isTauri()}
                onClick={onRefreshOsPrinters}
              >
                Refresh OS printers
              </button>
            </div>
            {osPrinters.length === 0 && isTauri() && (
              <p className="hint">
                No OS printers yet — install Nucleus / ZDesigner, add ZT510 in
                System Settings (Mac) or Printers (Windows), then Refresh.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
