import { useMemo, useState } from 'react'
import type { DataRow, LabelDocument } from '../types/label'
import {
  GHS_HAZARD_PRESETS,
  GHS_PICTOGRAMS,
  ghsPictogramPublicUrl,
  ghsToSampleData,
  resolveGhsPictogramDataUrl,
  type GhsPictogramId,
  type GhsSignal,
} from '../lib/ghs'
import {
  buildUdi,
  udiFromRow,
  validateUdiString,
  type UdiRegime,
} from '../lib/udi'
import {
  applyTraceAction,
  clearTraceLedger,
  exportLedgerCsv,
  exportLedgerJson,
  inventorySummary,
  listTraceItems,
  registerFromPrintRows,
  type TraceEventType,
  type TraceItem,
} from '../lib/trackTrace'
import { downloadText } from '../lib/exportLabel'
import { searchGudid, type GudidHit } from '../lib/gudid'

type Props = {
  doc: LabelDocument
  previewRow: DataRow
  onDocChange: (patch: Partial<LabelDocument>) => void
  onApplyBarcodeValue: (value: string) => void
  onStatus: (msg: string) => void
}

export function ComplianceTrackPanel({
  doc,
  previewRow,
  onDocChange,
  onApplyBarcodeValue,
  onStatus,
}: Props) {
  const [regime, setRegime] = useState<UdiRegime>('both')
  const [di, setDi] = useState(previewRow.gtin || '00012345678905')
  const [lot, setLot] = useState(previewRow.lot || '')
  const [serial, setSerial] = useState(previewRow.serial || '')
  const [expiry, setExpiry] = useState(previewRow.expiry || '280630')
  const [presetId, setPresetId] = useState(GHS_HAZARD_PRESETS[0]!.id)
  const [items, setItems] = useState<TraceItem[]>(() => listTraceItems())
  const summary = useMemo(() => inventorySummary(), [items])
  const [gudidQ, setGudidQ] = useState('')
  const [gudidHits, setGudidHits] = useState<GudidHit[]>([])
  const [gudidBusy, setGudidBusy] = useState(false)

  const udi = useMemo(
    () =>
      buildUdi(
        { di, lot, serial, expiryYymmdd: expiry, useMfgDate: false },
        regime,
      ),
    [di, lot, serial, expiry, regime],
  )

  function refreshItems() {
    setItems(listTraceItems())
  }

  function applyUdiToLabel() {
    onDocChange({
      sampleData: {
        ...doc.sampleData,
        gtin: udi.di,
        lot,
        serial,
        expiry,
        udi: udi.hri,
      },
    })
    onApplyBarcodeValue(udi.hri)
    onStatus(
      udi.ok
        ? 'UDI applied to sample data + barcode'
        : `UDI applied with issues: ${udi.errors.join('; ')}`,
    )
  }

  async function applyGhsPreset() {
    const preset = GHS_HAZARD_PRESETS.find((p) => p.id === presetId)
    if (!preset) return
    const sample = ghsToSampleData({
      productName: doc.sampleData.product_name || preset.label,
      signal: preset.signal as GhsSignal,
      pictogramIds: preset.pictograms,
      hCodes: preset.hCodes,
      pCodes: preset.pCodes,
      supplier: doc.sampleData.supplier || 'Ramko',
      cas: doc.sampleData.cas || '',
    })
    const pic = preset.pictograms[0] as GhsPictogramId | undefined
    let picSrc: string | undefined
    if (pic) {
      try {
        picSrc = await resolveGhsPictogramDataUrl(pic)
      } catch {
        picSrc = ghsPictogramPublicUrl(pic)
      }
    }
    const elements = doc.elements.map((el) => {
      if (el.type === 'image' && (el.name === 'GHS pictogram' || !el.src)) {
        return {
          ...el,
          src: picSrc || el.src,
          name: 'GHS pictogram',
        }
      }
      return el
    })
    onDocChange({ sampleData: { ...doc.sampleData, ...sample }, elements })
    onStatus(`GHS preset “${preset.label}” applied`)
  }

  function registerPreview() {
    const created = registerFromPrintRows([previewRow], {
      note: 'Manual register from Govern',
    })
    refreshItems()
    onStatus(`Registered ${created.length || 1} item(s) in Track & Trace`)
  }

  function act(itemId: string, type: TraceEventType) {
    applyTraceAction(itemId, type)
    refreshItems()
    onStatus(`${type} recorded`)
  }

  return (
    <div className="compliance-panel">
      <section>
        <h2>UDI pack (FDA / EU MDR)</h2>
        <p className="hint">
          Build DI + PI GS1 string for DataMatrix. Search openFDA GUDID below
          (lookup only — not an FDA submission).
        </p>
        <label className="field-stack">
          FDA GUDID search (brand / company / DI)
          <div className="row2">
            <input
              className="input"
              value={gudidQ}
              onChange={(e) => setGudidQ(e.target.value)}
              placeholder="e.g. 00850027865010"
            />
            <button
              type="button"
              className="btn btn-outline"
              disabled={gudidBusy}
              onClick={() => {
                void (async () => {
                  setGudidBusy(true)
                  try {
                    const hits = await searchGudid(gudidQ)
                    setGudidHits(hits)
                    onStatus(
                      hits.length
                        ? `GUDID: ${hits.length} hit(s)`
                        : 'GUDID: no results',
                    )
                  } catch (e) {
                    onStatus(e instanceof Error ? e.message : 'GUDID failed')
                  } finally {
                    setGudidBusy(false)
                  }
                })()
              }}
            >
              {gudidBusy ? '…' : 'Search'}
            </button>
          </div>
        </label>
        {gudidHits.length > 0 && (
          <ul className="layer-list">
            {gudidHits.map((h) => (
              <li key={h.di + h.brandName}>
                <div>
                  <strong>{h.brandName || h.di}</strong>
                  <span className="hint">
                    {' '}
                    {h.company} · {h.di}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setDi(h.di)
                    onDocChange({
                      sampleData: {
                        ...doc.sampleData,
                        gtin: h.di,
                        product_name: h.brandName || doc.sampleData.product_name,
                      },
                    })
                    onStatus(`Applied DI ${h.di} from GUDID`)
                  }}
                >
                  Use DI
                </button>
              </li>
            ))}
          </ul>
        )}
        <label className="field-stack">
          Regime
          <select
            className="input"
            value={regime}
            onChange={(e) => setRegime(e.target.value as UdiRegime)}
          >
            <option value="both">FDA + EU MDR</option>
            <option value="fda">FDA UDI</option>
            <option value="eu-mdr">EU MDR</option>
          </select>
        </label>
        <label className="field-stack">
          DI / GTIN
          <input className="input" value={di} onChange={(e) => setDi(e.target.value)} />
        </label>
        <label className="field-stack">
          Lot (AI 10)
          <input className="input" value={lot} onChange={(e) => setLot(e.target.value)} />
        </label>
        <label className="field-stack">
          Serial (AI 21)
          <input
            className="input"
            value={serial}
            onChange={(e) => setSerial(e.target.value)}
          />
        </label>
        <label className="field-stack">
          Expiry YYMMDD (AI 17)
          <input
            className="input"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
          />
        </label>
        <p className="hint mono">{udi.hri || '—'}</p>
        {udi.errors.map((e) => (
          <p key={e} className="hint danger-text">
            {e}
          </p>
        ))}
        {udi.warnings.map((w) => (
          <p key={w} className="hint">
            {w}
          </p>
        ))}
        <div className="stack-btns">
          <button type="button" className="btn btn-primary" onClick={applyUdiToLabel}>
            Apply UDI to label
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              const v = validateUdiString(udi.hri)
              onStatus(
                v.ok ? 'UDI string valid' : `UDI invalid: ${v.errors.join('; ')}`,
              )
            }}
          >
            Validate
          </button>
          <button
            type="button"
            className="btn btn-subtle"
            onClick={() => {
              downloadText(
                JSON.stringify(udi.gudid, null, 2),
                'gudid-fields.json',
              )
              onStatus('GUDID-friendly JSON downloaded')
            }}
          >
            Export GUDID JSON
          </button>
          <button
            type="button"
            className="btn btn-subtle"
            onClick={() => {
              const f = udiFromRow(previewRow)
              setDi(f.di)
              setLot(f.lot ?? '')
              setSerial(f.serial ?? '')
              setExpiry(f.expiryYymmdd ?? '')
            }}
          >
            Load from preview row
          </button>
        </div>
      </section>

      <section>
        <h2>GHS pack</h2>
        <p className="hint">
          Hazard presets + official GHS diamond artwork. Use the GHS Chemical
          template for best layout.
        </p>
        <label className="field-stack">
          Hazard preset
          <select
            className="input"
            value={presetId}
            onChange={(e) => setPresetId(e.target.value)}
          >
            {GHS_HAZARD_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <div className="ghs-pic-row">
          {GHS_PICTOGRAMS.map((p) => (
            <img
              key={p.id}
              src={ghsPictogramPublicUrl(p.id)}
              alt={p.name}
              title={`${p.id} ${p.name}`}
              width={40}
              height={40}
            />
          ))}
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void applyGhsPreset()}
        >
          Apply GHS preset to label
        </button>
      </section>

      <section>
        <h2>Track &amp; Trace ledger</h2>
        <p className="hint">
          Item ledger on this device. Register from print or manually. Export for
          ERP/WMS — not a hosted inventory cloud.
        </p>
        <p className="hint">
          Items: {summary.totalItems} · DIs: {summary.uniqueDi} ·{' '}
          {Object.entries(summary.byStatus)
            .map(([k, v]) => `${k}=${v}`)
            .join(' · ') || 'empty'}
        </p>
        <div className="stack-btns">
          <button type="button" className="btn btn-primary" onClick={registerPreview}>
            Register preview row
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              downloadText(exportLedgerCsv(), 'ramko-trace-ledger.csv')
              onStatus('Ledger CSV exported')
            }}
          >
            Export CSV
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              downloadText(exportLedgerJson(), 'ramko-trace-ledger.json')
              onStatus('Ledger JSON exported (ERP sync file)')
            }}
          >
            Export JSON
          </button>
          <button
            type="button"
            className="btn btn-subtle"
            onClick={() => {
              clearTraceLedger()
              refreshItems()
              onStatus('Ledger cleared')
            }}
          >
            Clear ledger
          </button>
        </div>
        <ul className="layer-list">
          {items.slice(0, 40).map((i) => (
            <li key={i.id} className="trace-row">
              <div>
                <strong>{i.productName || i.sku || i.di}</strong>
                <span className="hint">
                  {' '}
                  {i.status} · SN {i.serial} · {i.location}
                </span>
              </div>
              <div className="add-row">
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => act(i.id, 'receive')}
                >
                  Receive
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => act(i.id, 'ship')}
                >
                  Ship
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => act(i.id, 'transfer')}
                >
                  Transfer
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => act(i.id, 'quarantine')}
                >
                  Hold
                </button>
              </div>
            </li>
          ))}
          {!items.length && (
            <li className="hint">No items yet — print UDI labels or register.</li>
          )}
        </ul>
      </section>
    </div>
  )
}
