import { useEffect, useMemo, useState } from 'react'
import type {
  BarcodeSymbology,
  DataRow,
  ElementType,
  LabelDocument,
  LabelElement,
} from './types/label'
import { createDefaultDocument, createElement } from './lib/defaults'
import { buildRowData } from './lib/serial'
import { downloadBlob, exportPdf, exportPng } from './lib/exportLabel'
import { getTheme, setTheme, type RamkoTheme } from './lib/theme'
import {
  alignElements,
  type AlignMode,
  reorderElement,
  type ZOrderMode,
} from './lib/align'
import {
  canRedo,
  canUndo,
  commit,
  createHistory,
  redo,
  undo,
  type DocHistory,
} from './lib/history'
import type { BarcodeOption } from './lib/barcodeCatalog'
import { LabelCanvas } from './components/LabelCanvas'
import { Inspector } from './components/Inspector'
import { BatchPrintPanel } from './components/BatchPrintPanel'
import { BarcodePicker } from './components/BarcodePicker'
import './App.css'

const ZOOM_MIN = 0.5
const ZOOM_MAX = 4
const ZOOM_STEP = 0.25

export default function App() {
  const [history, setHistory] = useState<DocHistory>(() =>
    createHistory(createDefaultDocument()),
  )
  const doc = history.present
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [status, setStatus] = useState('Ready — load a CSV or export ZPL')
  const [busy, setBusy] = useState(false)
  const [theme, setThemeState] = useState<RamkoTheme>(() => getTheme())
  const [snapOn, setSnapOn] = useState(true)
  const [gridOn, setGridOn] = useState(true)
  const [rulersOn, setRulersOn] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [barcodePickerOpen, setBarcodePickerOpen] = useState(false)
  const [barcodePickerMode, setBarcodePickerMode] = useState<'add' | 'edit'>(
    'add',
  )
  const [previewData, setPreviewData] = useState<DataRow>(() =>
    buildRowData(createDefaultDocument(), undefined, 0),
  )

  const selected = useMemo(
    () => doc.elements.find((e) => e.id === selectedId) ?? null,
    [doc.elements, selectedId],
  )

  function setDoc(
    next: LabelDocument | ((d: LabelDocument) => LabelDocument),
    opts?: { record?: boolean },
  ) {
    setHistory((h) => {
      const value = typeof next === 'function' ? next(h.present) : next
      return commit(h, value, opts)
    })
  }

  function updateDoc(patch: Partial<LabelDocument>) {
    setDoc((d) => {
      const next = { ...d, ...patch }
      setPreviewData((prev) => buildRowData(next, prev, 0))
      return next
    })
  }

  function updateElement(id: string, patch: Partial<LabelElement>) {
    setDoc((d) => ({
      ...d,
      elements: d.elements.map((el) =>
        el.id === id ? ({ ...el, ...patch } as LabelElement) : el,
      ),
    }))
  }

  function replaceDoc(next: LabelDocument) {
    setDoc(next)
    setPreviewData((prev) => buildRowData(next, prev, 0))
  }

  function addElement(type: ElementType) {
    if (type === 'barcode') {
      setBarcodePickerMode('add')
      setBarcodePickerOpen(true)
      return
    }
    const el = createElement(type, doc.size)
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }))
    setSelectedId(el.id)
  }

  function openBarcodePickerEdit() {
    setBarcodePickerMode('edit')
    setBarcodePickerOpen(true)
  }

  function handleBarcodePicked(symbology: BarcodeSymbology, option: BarcodeOption) {
    setBarcodePickerOpen(false)
    if (barcodePickerMode === 'edit' && selected?.type === 'barcode') {
      updateElement(selected.id, {
        symbology,
        humanReadable: option.humanReadable !== false,
      })
      setStatus(`Symbology: ${option.label}`)
      return
    }
    const el = createElement('barcode', doc.size)
    if (el.type === 'barcode') {
      el.symbology = symbology
      el.humanReadable = option.humanReadable !== false
    }
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }))
    setSelectedId(el.id)
    setStatus(`Added barcode: ${option.label}`)
  }

  function deleteSelected() {
    if (!selectedId) return
    setDoc((d) => ({
      ...d,
      elements: d.elements.filter((e) => e.id !== selectedId),
    }))
    setSelectedId(null)
  }

  function insertField(field: string) {
    if (!selected || (selected.type !== 'text' && selected.type !== 'barcode')) {
      setStatus('Select a text or barcode element to insert a field')
      return
    }
    const token = `{{${field}}}`
    const next =
      selected.value.length === 0 ? token : `${selected.value}${token}`
    updateElement(selected.id, { value: next })
    setStatus(`Inserted ${token}`)
  }

  function handleUndo() {
    setHistory((h) => {
      if (!canUndo(h)) return h
      const next = undo(h)
      setPreviewData((prev) => buildRowData(next.present, prev, 0))
      setStatus('Undo')
      return next
    })
  }

  function handleRedo() {
    setHistory((h) => {
      if (!canRedo(h)) return h
      const next = redo(h)
      setPreviewData((prev) => buildRowData(next.present, prev, 0))
      setStatus('Redo')
      return next
    })
  }

  function handleAlign(mode: AlignMode) {
    if (!selectedId) return
    setDoc((d) => alignElements(d, [selectedId], mode))
    setStatus(`Aligned ${mode}`)
  }

  function handleZOrder(mode: ZOrderMode) {
    if (!selectedId) return
    setDoc((d) => reorderElement(d, selectedId, mode))
    setStatus(`Layer: ${mode}`)
  }

  function handleRotate90() {
    if (!selectedId || !selected) return
    const next = ((selected.rotation || 0) + 90) % 360
    updateElement(selectedId, { rotation: next })
    setStatus(`Rotated to ${next}°`)
  }

  function bumpZoom(delta: number) {
    setZoom((z) =>
      Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((z + delta) * 100) / 100)),
    )
  }

  function changeTheme(next: RamkoTheme) {
    setTheme(next)
    setThemeState(next)
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey
      const target = e.target as HTMLElement | null
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      if (typing) return
      if (mod && e.key === 'z' && !e.shiftKey) {
        e.preventDefault()
        handleUndo()
        return
      }
      if (mod && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault()
        handleRedo()
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault()
        deleteSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  async function handleExportPng() {
    try {
      setBusy(true)
      setStatus('Exporting PNG…')
      const blob = await exportPng(doc, previewData)
      downloadBlob(blob, `${slug(doc.name)}.png`)
      setStatus('PNG exported')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'PNG export failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleExportPdf() {
    try {
      setBusy(true)
      setStatus('Exporting PDF…')
      const blob = await exportPdf(doc, previewData)
      downloadBlob(blob, `${slug(doc.name)}.pdf`)
      setStatus('PDF exported (exact label size)')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'PDF export failed')
    } finally {
      setBusy(false)
    }
  }

  function handleSaveJson() {
    const blob = new Blob([JSON.stringify(doc, null, 2)], {
      type: 'application/json',
    })
    downloadBlob(blob, `${slug(doc.name)}.ramko.json`)
    setStatus('Template saved as JSON')
  }

  function handleLoadJson(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as LabelDocument
        if (parsed.version !== 1 || !parsed.elements || !parsed.size) {
          throw new Error('Not a Ramko Track v1 template')
        }
        setHistory(createHistory(parsed))
        setSelectedId(null)
        setPreviewData(buildRowData(parsed, undefined, 0))
        setStatus(`Loaded “${parsed.name}”`)
      } catch (err) {
        setStatus(err instanceof Error ? err.message : 'Load failed')
      }
    }
    reader.readAsText(file)
  }

  const hasSelection = Boolean(selectedId)
  const zoomPct = Math.round(zoom * 100)

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img
            className="brand-logo"
            src="/assets/ramko-logo.png"
            alt="RAMKO"
          />
          <div>
            <h1>Ramko Track</h1>
            <p>Design · CSV batch · ZPL print</p>
          </div>
        </div>

        <div className="topbar-right">
          <div className="segmented" role="group" aria-label="Theme">
            {(['dark', 'light', 'brand'] as const).map((t) => (
              <button
                key={t}
                type="button"
                data-theme-set={t}
                aria-pressed={theme === t}
                onClick={() => changeTheme(t)}
              >
                {t === 'dark' ? 'Dark' : t === 'light' ? 'Light' : 'Brand'}
              </button>
            ))}
          </div>

          <div className="actions">
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!canUndo(history)}
              onClick={handleUndo}
              title="Undo (⌘Z)"
            >
              Undo
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!canRedo(history)}
              onClick={handleRedo}
              title="Redo (⌘⇧Z)"
            >
              Redo
            </button>
            <span className="sep" />
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleAlign('left')}
              title="Align left"
            >
              L
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleAlign('center-h')}
              title="Align center"
            >
              C
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleAlign('right')}
              title="Align right"
            >
              R
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleAlign('top')}
              title="Align top"
            >
              T
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleAlign('middle')}
              title="Align middle"
            >
              M
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleAlign('bottom')}
              title="Align bottom"
            >
              B
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={handleRotate90}
              title="Rotate selected 90°"
            >
              Rotate 90°
            </button>
            <span className="sep" />
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleZOrder('backward')}
              title="Send backward"
            >
              Back
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleZOrder('forward')}
              title="Bring forward"
            >
              Fwd
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleZOrder('back')}
              title="Send to back"
            >
              Bottom
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={!hasSelection}
              onClick={() => handleZOrder('front')}
              title="Bring to front"
            >
              Top
            </button>
            <span className="sep" />
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              aria-pressed={snapOn}
              onClick={() => setSnapOn((v) => !v)}
              title="Snap to 1 mm grid"
            >
              Snap {snapOn ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              aria-pressed={gridOn}
              onClick={() => setGridOn((v) => !v)}
              title="Show grid"
            >
              Grid {gridOn ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              aria-pressed={rulersOn}
              onClick={() => setRulersOn((v) => !v)}
              title="Show mm rulers"
            >
              Rulers {rulersOn ? 'On' : 'Off'}
            </button>
            <span className="sep" />
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={zoom <= ZOOM_MIN}
              onClick={() => bumpZoom(-ZOOM_STEP)}
              title="Zoom out"
            >
              −
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => setZoom(1)}
              title="Reset zoom"
            >
              {zoomPct}%
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              disabled={zoom >= ZOOM_MAX}
              onClick={() => bumpZoom(ZOOM_STEP)}
              title="Zoom in"
            >
              +
            </button>
            <span className="sep" />
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => addElement('text')}
            >
              + Text
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => addElement('barcode')}
            >
              + Barcode
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => addElement('image')}
            >
              + Image
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => addElement('rect')}
            >
              + Box
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => addElement('line')}
            >
              + Line
            </button>
            <span className="sep" />
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handleSaveJson}
            >
              Save JSON
            </button>
            <label className="btn btn-outline btn-sm file-btn">
              Load
              <input
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleLoadJson(f)
                  e.target.value = ''
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={handleExportPng}
            >
              Export PNG
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={handleExportPdf}
            >
              Export PDF
            </button>
          </div>
        </div>
      </header>

      <main className="workspace three">
        <BatchPrintPanel
          doc={doc}
          onDocChange={updateDoc}
          onStatus={setStatus}
          onInsertField={insertField}
          onPreviewRow={(row) => {
            if (row) setPreviewData(row)
          }}
        />
        <LabelCanvas
          doc={doc}
          previewData={previewData}
          selectedId={selectedId}
          snapMm={snapOn ? 1 : 0}
          showGrid={gridOn}
          showRulers={rulersOn}
          zoom={zoom}
          onSelect={setSelectedId}
          onUpdateElement={updateElement}
        />
        <Inspector
          doc={doc}
          selected={selected}
          onDocChange={updateDoc}
          onReplaceDoc={replaceDoc}
          onElementChange={updateElement}
          onSampleDataChange={(key, value) => {
            setDoc((d) => {
              const next = {
                ...d,
                sampleData: { ...d.sampleData, [key]: value },
              }
              setPreviewData((prev) => ({ ...prev, [key]: value }))
              return next
            })
          }}
          onDeleteSelected={deleteSelected}
          onOpenBarcodePicker={openBarcodePickerEdit}
        />
      </main>

      <footer className="statusbar">
        <span>{status}</span>
        <span>Ramko UI · local-first · no printer lock</span>
      </footer>

      <BarcodePicker
        open={barcodePickerOpen}
        current={
          selected?.type === 'barcode' ? selected.symbology : undefined
        }
        onClose={() => setBarcodePickerOpen(false)}
        onSelect={handleBarcodePicked}
      />
    </div>
  )
}

function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'ramko-label'
  )
}
