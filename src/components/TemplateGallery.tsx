import { useEffect, useMemo, useRef, useState } from 'react'
import type { LabelDocument, LabelElement } from '../types/label'
import {
  formatCustomSizeLabel,
  loadCustomSizePresets,
  normalizeCustomSizeMm,
  removeCustomSizePreset,
  sizeFromInches,
  upsertCustomSizePreset,
  type CustomSizePreset,
} from '../lib/customSizePresets'
import { formatSizeInches } from '../lib/import/btw'
import { LABEL_TEMPLATES, buildBlankCustomSize, type LabelTemplate } from '../lib/templates'
import {
  isImportedLibraryEntry,
  loadLibrary,
  type LibraryEntry,
} from '../lib/templateLibrary'
import { mmToInch } from '../lib/zebraStocks'

type Props = {
  activeName?: string
  onPick: (tpl: LabelTemplate) => void
  onCreateCustom: (doc: LabelDocument) => void
  /** Open a saved library template (including imported BarTender packs). */
  onPickLibrary?: (doc: LabelDocument, entry: LibraryEntry) => void
  /** One-click path: pick Bartender1.zip (or similar) → save as Ramko templates. */
  onImportBartenderZip?: (file: File) => void
  importBusy?: boolean
}

type Unit = 'in' | 'mm'

type SizeGroup = {
  key: string
  label: string
  area: number
  entries: LibraryEntry[]
}

function previewSrcFromDoc(doc: LabelDocument | undefined): string | null {
  if (!doc) return null
  const img = doc.elements.find(
    (el): el is LabelElement & { type: 'image'; src: string } =>
      el.type === 'image' &&
      typeof el.src === 'string' &&
      el.src.startsWith('data:image'),
  )
  return img?.src ?? null
}

function entrySizeKey(entry: LibraryEntry): string {
  const doc = entry.versions[0]?.doc
  if (!doc) return 'unknown'
  return `${doc.size.w.toFixed(2)}x${doc.size.h.toFixed(2)}`
}

function entrySizeLabel(entry: LibraryEntry): string {
  const doc = entry.versions[0]?.doc
  if (!doc) return 'Unknown size'
  return formatSizeInches(doc.size.w, doc.size.h)
}

function groupImportedBySize(entries: LibraryEntry[]): SizeGroup[] {
  const map = new Map<string, SizeGroup>()
  for (const entry of entries) {
    const doc = entry.versions[0]?.doc
    const key = entrySizeKey(entry)
    const label = entrySizeLabel(entry)
    const area = doc ? doc.size.w * doc.size.h : Number.POSITIVE_INFINITY
    let group = map.get(key)
    if (!group) {
      group = { key, label, area, entries: [] }
      map.set(key, group)
    }
    group.entries.push(entry)
  }
  for (const g of map.values()) {
    g.entries.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    )
  }
  return [...map.values()].sort((a, b) => a.area - b.area || a.label.localeCompare(b.label))
}

export function TemplateGallery({
  activeName,
  onPick,
  onCreateCustom,
  onPickLibrary,
  onImportBartenderZip,
  importBusy = false,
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
  const [sizeFilter, setSizeFilter] = useState<string>('all')
  const zipInputRef = useRef<HTMLInputElement>(null)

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
  const imported = library.filter(isImportedLibraryEntry)
  const otherSaved = library.filter((e) => !isImportedLibraryEntry(e))
  const showLibrary = Boolean(onPickLibrary)
  const showImportCta = Boolean(onImportBartenderZip)

  const sizeGroups = useMemo(() => groupImportedBySize(imported), [imported])

  useEffect(() => {
    if (sizeFilter === 'all') return
    if (!sizeGroups.some((g) => g.key === sizeFilter)) {
      setSizeFilter('all')
    }
  }, [sizeFilter, sizeGroups])

  const visibleGroups =
    sizeFilter === 'all'
      ? sizeGroups
      : sizeGroups.filter((g) => g.key === sizeFilter)

  return (
    <section className="templates">
      {showLibrary && (
        <div className="imported-templates-panel">
          <div className="imported-templates-head">
            <div className="imported-templates-title-row">
              <h2>From Bartender pack</h2>
              <span className="imported-count-badge" aria-label={`${imported.length} imported`}>
                {imported.length}
              </span>
            </div>
            {imported.length > 0 && (
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={refreshLibrary}
                title="Reload from this browser’s saved library"
              >
                Refresh
              </button>
            )}
          </div>
          <p className="hint">
            Organized by label size — pick a size, then a template. Canvas opens at
            that exact size. Re-import the zip once to refresh sizes on older
            library entries.
          </p>

          {imported.length === 0 ? (
            <div className="imported-empty">
              <p className="imported-empty-lead">
                No imported templates yet. Bring in your shop pack so they show up
                here for quick selection.
              </p>
              {showImportCta && (
                <label
                  className={`btn btn-primary imported-zip-cta${importBusy ? ' is-disabled' : ''}`}
                >
                  {importBusy
                    ? 'Importing Bartender zip…'
                    : 'Import your Bartender zip (e.g. Bartender1.zip from Downloads)'}
                  <input
                    ref={zipInputRef}
                    type="file"
                    accept=".zip,application/zip,application/x-zip-compressed"
                    hidden
                    disabled={importBusy}
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file && onImportBartenderZip) onImportBartenderZip(file)
                      e.target.value = ''
                    }}
                  />
                </label>
              )}
            </div>
          ) : (
            <>
              <div
                className="imported-size-filters"
                role="toolbar"
                aria-label="Filter by label size"
              >
                <button
                  type="button"
                  className={`imported-size-chip${sizeFilter === 'all' ? ' is-active' : ''}`}
                  onClick={() => setSizeFilter('all')}
                >
                  All
                </button>
                {sizeGroups.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    className={`imported-size-chip${sizeFilter === g.key ? ' is-active' : ''}`}
                    onClick={() => setSizeFilter(g.key)}
                  >
                    {g.label}
                    <span className="imported-size-chip-count">{g.entries.length}</span>
                  </button>
                ))}
              </div>

              <div className="imported-size-sections">
                {visibleGroups.map((group) => (
                  <section key={group.key} className="imported-size-section">
                    <header className="imported-size-section-head">
                      <h3 className="imported-size-section-title">{group.label}</h3>
                      <span className="imported-size-section-count">
                        {group.entries.length}{' '}
                        {group.entries.length === 1 ? 'template' : 'templates'}
                      </span>
                    </header>
                    <div className="imported-template-grid">
                      {group.entries.map((entry) => {
                        const latest = entry.versions[0]
                        const doc = latest?.doc
                        const active = activeName === entry.name
                        const thumb = previewSrcFromDoc(doc)
                        const size = entrySizeLabel(entry)
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            className={`imported-template-card${active ? ' is-active' : ''}`}
                            disabled={!doc || !onPickLibrary}
                            onClick={() => {
                              if (!doc || !onPickLibrary) return
                              onPickLibrary(structuredClone(doc), entry)
                            }}
                          >
                            <span className="imported-template-size" aria-label="Label size">
                              {size}
                            </span>
                            <span className="imported-template-thumb" aria-hidden>
                              {thumb ? (
                                <img src={thumb} alt="" />
                              ) : (
                                <span className="imported-size-badge">{size}</span>
                              )}
                            </span>
                            <span className="imported-template-meta">
                              <span className="imported-template-name">{entry.name}</span>
                              <span className="imported-template-blurb">
                                v{latest?.version ?? 1}
                                {doc
                                  ? ` · ${doc.size.w.toFixed(1)}×${doc.size.h.toFixed(1)} mm`
                                  : ''}
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </section>
                ))}
              </div>

              {showImportCta && (
                <label
                  className={`btn btn-outline imported-zip-cta-secondary${importBusy ? ' is-disabled' : ''}`}
                >
                  {importBusy
                    ? 'Importing…'
                    : 'Re-import Bartender zip (fixes sizes on same templates)'}
                  <input
                    type="file"
                    accept=".zip,application/zip,application/x-zip-compressed"
                    hidden
                    disabled={importBusy}
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file && onImportBartenderZip) onImportBartenderZip(file)
                      e.target.value = ''
                    }}
                  />
                </label>
              )}
            </>
          )}
        </div>
      )}

      <h2>Stock templates</h2>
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

      {showLibrary && otherSaved.length > 0 && (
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
            Labels you saved from the canvas (not from a zip pack). Synced to the
            central relay when connected.
          </p>
          <div className="template-grid">
            {otherSaved.map((entry) => {
              const latest = entry.versions[0]
              const doc = latest?.doc
              const active = activeName === entry.name
              const size = doc
                ? formatSizeInches(doc.size.w, doc.size.h)
                : `v${latest?.version ?? 1}`
              return (
                <button
                  key={entry.id}
                  type="button"
                  className={`template-card${active ? ' is-active' : ''}`}
                  disabled={!doc}
                  onClick={() => {
                    if (!doc || !onPickLibrary) return
                    onPickLibrary(structuredClone(doc), entry)
                  }}
                >
                  <span className="template-card-name">{entry.name}</span>
                  <span className="template-card-blurb">
                    {size} · Library v{latest?.version ?? 1}
                  </span>
                </button>
              )
            })}
          </div>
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
