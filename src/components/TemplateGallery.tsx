import { useEffect, useState } from 'react'
import type { LabelDocument } from '../types/label'
import {
  formatCustomSizeLabel,
  loadCustomSizePresets,
  normalizeCustomSizeMm,
  removeCustomSizePreset,
  sizeFromInches,
  upsertCustomSizePreset,
  type CustomSizePreset,
} from '../lib/customSizePresets'
import { LABEL_TEMPLATES, buildBlankCustomSize, type LabelTemplate } from '../lib/templates'
import { loadLibrary, type LibraryEntry } from '../lib/templateLibrary'
import { mmToInch } from '../lib/zebraStocks'

type Props = {
  activeName?: string
  onPick: (tpl: LabelTemplate) => void
  onCreateCustom: (doc: LabelDocument) => void
  /** Open a saved library template (including imported BarTender packs). */
  onPickLibrary?: (doc: LabelDocument, entry: LibraryEntry) => void
}

type Unit = 'in' | 'mm'

export function TemplateGallery({
  activeName,
  onPick,
  onCreateCustom,
  onPickLibrary,
}: Props) {
  const [unit, setUnit] = useState<Unit>('in')
  const [w, setW] = useState(4)
  const [h, setH] = useState(2)
  const [name, setName] = useState('')
  const [remember, setRemember] = useState(true)
  const [presets, setPresets] = useState<CustomSizePreset[]>(() =>
    loadCustomSizePresets(),
  )
  const [library, setLibrary] = useState<LibraryEntry[]>(() => loadLibrary())
  const [error, setError] = useState('')

  function refreshLibrary() {
    setLibrary(loadLibrary())
  }

  useEffect(() => {
    const onChange = () => setLibrary(loadLibrary())
    window.addEventListener('ramko-library-changed', onChange)
    return () => window.removeEventListener('ramko-library-changed', onChange)
  }, [])

  function sizeMm(): { w: number; h: number } | null {
    const wn = Number(w)
    const hn = Number(h)
    if (!Number.isFinite(wn) || !Number.isFinite(hn) || wn <= 0 || hn <= 0) {
      return null
    }
    return unit === 'in'
      ? sizeFromInches(wn, hn)
      : normalizeCustomSizeMm(wn, hn)
  }

  function createCustom() {
    const size = sizeMm()
    if (!size) {
      setError('Enter a valid width and height greater than 0.')
      return
    }
    if (size.w > 600 || size.h > 600) {
      setError('Max size is 600 mm on each side.')
      return
    }
    setError('')
    const label = name.trim()
    if (remember) {
      const preset = upsertCustomSizePreset({
        name: label,
        wMm: size.w,
        hMm: size.h,
      })
      setPresets(loadCustomSizePresets())
      onCreateCustom(buildBlankCustomSize(preset.wMm, preset.hMm, preset.name))
      return
    }
    onCreateCustom(buildBlankCustomSize(size.w, size.h, label || undefined))
  }

  function applyPreset(p: CustomSizePreset) {
    onCreateCustom(buildBlankCustomSize(p.wMm, p.hMm, p.name))
  }

  function deletePreset(id: string) {
    removeCustomSizePreset(id)
    setPresets(loadCustomSizePresets())
  }

  function switchUnit(next: Unit) {
    if (next === unit) return
    const size = sizeMm()
    if (size) {
      if (next === 'in') {
        setW(mmToInch(size.w))
        setH(mmToInch(size.h))
      } else {
        setW(size.w)
        setH(size.h)
      }
    }
    setUnit(next)
  }

  const preview = sizeMm()

  const imported = library.filter((e) => e.id.startsWith('import_'))
  const otherSaved = library.filter((e) => !e.id.startsWith('import_'))

  return (
    <section className="templates">
      <h2>Templates</h2>
      <p className="hint">Start from a stock layout, then customize on the canvas.</p>
      <div className="template-grid">
        {LABEL_TEMPLATES.map((tpl) => {
          const active = activeName === tpl.name
          return (
            <button
              key={tpl.id}
              type="button"
              className={`template-card${active ? ' is-active' : ''}`}
              onClick={() => onPick(tpl)}
            >
              <span className="template-card-name">{tpl.name}</span>
              <span className="template-card-blurb">{tpl.blurb}</span>
            </button>
          )
        })}
      </div>

      {(imported.length > 0 || otherSaved.length > 0) && onPickLibrary && (
        <div className="library-templates-panel">
          <div className="library-templates-head">
            <h2>My Ramko templates</h2>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={refreshLibrary}
              title="Reload from this browser’s saved library"
            >
              Refresh
            </button>
          </div>
          <p className="hint">
            Saved labels and imported BarTender packs (stored in this browser;
            synced to the central relay when connected).
          </p>
          {imported.length > 0 && (
            <>
              <h3 className="library-templates-sub">Imported packs</h3>
              <div className="template-grid">
                {imported.map((entry) => {
                  const latest = entry.versions[0]
                  const doc = latest?.doc
                  const active = activeName === entry.name
                  const sizeBlurb = doc
                    ? `${mmToInch(doc.size.w)}×${mmToInch(doc.size.h)}″ · v${latest?.version ?? 1}`
                    : `v${latest?.version ?? 1}`
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className={`template-card${active ? ' is-active' : ''}`}
                      disabled={!doc}
                      onClick={() => {
                        if (!doc) return
                        onPickLibrary(structuredClone(doc), entry)
                      }}
                    >
                      <span className="template-card-name">{entry.name}</span>
                      <span className="template-card-blurb">{sizeBlurb}</span>
                    </button>
                  )
                })}
              </div>
            </>
          )}
          {otherSaved.length > 0 && (
            <>
              <h3 className="library-templates-sub">Saved labels</h3>
              <div className="template-grid">
                {otherSaved.map((entry) => {
                  const latest = entry.versions[0]
                  const doc = latest?.doc
                  const active = activeName === entry.name
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className={`template-card${active ? ' is-active' : ''}`}
                      disabled={!doc}
                      onClick={() => {
                        if (!doc) return
                        onPickLibrary(structuredClone(doc), entry)
                      }}
                    >
                      <span className="template-card-name">{entry.name}</span>
                      <span className="template-card-blurb">
                        Library v{latest?.version ?? 1}
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}

      <div className="custom-size-panel">
        <h2>Custom size</h2>
        <p className="hint">
          Create a blank template at any width × height (thermal roll or sheet).
        </p>

        <div className="unit-toggle" role="group" aria-label="Size units">
          <button
            type="button"
            className={`btn btn-sm${unit === 'in' ? ' btn-primary' : ' btn-outline'}`}
            onClick={() => switchUnit('in')}
          >
            Inches
          </button>
          <button
            type="button"
            className={`btn btn-sm${unit === 'mm' ? ' btn-primary' : ' btn-outline'}`}
            onClick={() => switchUnit('mm')}
          >
            Millimeters
          </button>
        </div>

        <div className="row2">
          <label className="field-stack">
            Width ({unit})
            <input
              className="input"
              type="number"
              min={unit === 'in' ? 0.25 : 1}
              step={unit === 'in' ? 0.125 : 0.1}
              value={w}
              onChange={(e) => setW(Number(e.target.value))}
            />
          </label>
          <label className="field-stack">
            Height ({unit})
            <input
              className="input"
              type="number"
              min={unit === 'in' ? 0.25 : 1}
              step={unit === 'in' ? 0.125 : 0.1}
              value={h}
              onChange={(e) => setH(Number(e.target.value))}
            />
          </label>
        </div>

        <label className="field-stack">
          Template name (optional)
          <input
            className="input"
            type="text"
            placeholder={
              preview
                ? `Custom ${mmToInch(preview.w)}×${mmToInch(preview.h)}″`
                : 'Custom label'
            }
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <label className="check-row">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          Remember this size in My custom sizes
        </label>

        {preview && (
          <p className="hint custom-size-preview">
            {formatCustomSizeLabel(preview.w, preview.h)}
          </p>
        )}
        {error && <p className="hint warn-hint">{error}</p>}

        <button
          type="button"
          className="btn btn-primary"
          onClick={createCustom}
        >
          Create blank template
        </button>

        {presets.length > 0 && (
          <div className="saved-custom-sizes">
            <h3>My custom sizes</h3>
            <div className="template-grid">
              {presets.map((p) => (
                <div key={p.id} className="custom-size-card">
                  <button
                    type="button"
                    className="template-card"
                    onClick={() => applyPreset(p)}
                  >
                    <span className="template-card-name">{p.name}</span>
                    <span className="template-card-blurb">
                      {formatCustomSizeLabel(p.wMm, p.hMm)}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm custom-size-remove"
                    title="Remove saved size"
                    onClick={() => deletePreset(p.id)}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
