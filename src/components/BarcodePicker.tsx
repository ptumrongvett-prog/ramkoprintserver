import { useEffect, useMemo, useState } from 'react'
import type { BarcodeSymbology } from '../types/label'
import { renderBarcodeDataUrl } from '../lib/barcode'
import {
  BARCODE_CATEGORIES,
  type BarcodeCategoryId,
  type BarcodeOption,
} from '../lib/barcodeCatalog'

type Props = {
  open: boolean
  current?: BarcodeSymbology
  onClose: () => void
  onSelect: (symbology: BarcodeSymbology, option: BarcodeOption) => void
}

export function BarcodePicker({ open, current, onClose, onSelect }: Props) {
  const [categoryId, setCategoryId] = useState<BarcodeCategoryId>('common')
  const [hover, setHover] = useState<BarcodeOption | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string>('')

  const category = useMemo(
    () =>
      BARCODE_CATEGORIES.find((c) => c.id === categoryId) ??
      BARCODE_CATEGORIES[0],
    [categoryId],
  )

  const active = hover ?? category.options[0] ?? null

  useEffect(() => {
    if (!open || !active) {
      setPreviewUrl('')
      return
    }
    let alive = true
    renderBarcodeDataUrl({
      symbology: active.id,
      text: active.sample,
      widthPx: 280,
      heightPx: 120,
      humanReadable: active.humanReadable !== false,
    }).then((url) => {
      if (alive) setPreviewUrl(url)
    })
    return () => {
      alive = false
    }
  }, [open, active])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal barcode-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby="barcode-picker-title"
      >
        <header className="modal-header">
          <h2 id="barcode-picker-title">Select Bar Code</h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close"
          >
            Close
          </button>
        </header>

        <div className="barcode-picker-body">
          <nav className="barcode-cats" aria-label="Barcode categories">
            {BARCODE_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className="barcode-cat"
                aria-pressed={cat.id === categoryId}
                onClick={() => {
                  setCategoryId(cat.id)
                  setHover(null)
                }}
              >
                {cat.label}
              </button>
            ))}
          </nav>

          <div className="barcode-list">
            {category.options.map((opt) => (
              <button
                key={`${category.id}-${opt.id}-${opt.label}`}
                type="button"
                className="barcode-option"
                aria-pressed={opt.id === current}
                onMouseEnter={() => setHover(opt)}
                onFocus={() => setHover(opt)}
                onClick={() => onSelect(opt.id, opt)}
              >
                <span className="barcode-option-label">{opt.label}</span>
                <span className="barcode-option-id">{opt.id}</span>
              </button>
            ))}
          </div>

          <aside className="barcode-preview-pane">
            <p className="hint">Live preview</p>
            <div className="barcode-preview-frame">
              {previewUrl ? (
                <img src={previewUrl} alt={active?.label ?? 'Barcode preview'} />
              ) : (
                <span className="hint">Rendering…</span>
              )}
            </div>
            {active && (
              <>
                <p className="barcode-preview-name">{active.label}</p>
                <p className="hint">Sample: {active.sample.slice(0, 48)}</p>
              </>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!active}
              onClick={() => active && onSelect(active.id, active)}
            >
              Use this symbology
            </button>
          </aside>
        </div>
      </div>
    </div>
  )
}
