import { useState } from 'react'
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
import { mmToInch } from '../lib/zebraStocks'

type Props = {
  activeName?: string
  onPick: (tpl: LabelTemplate) => void
  onCreateCustom: (doc: LabelDocument) => void
}

type Unit = 'in' | 'mm'

export function TemplateGallery({ activeName, onPick, onCreateCustom }: Props) {
  const [unit, setUnit] = useState<Unit>('in')
  const [w, setW] = useState(4)
  const [h, setH] = useState(2)
  const [name, setName] = useState('')
  const [remember, setRemember] = useState(true)
  const [presets, setPresets] = useState<CustomSizePreset[]>(() =>
    loadCustomSizePresets(),
  )
  const [error, setError] = useState('')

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
