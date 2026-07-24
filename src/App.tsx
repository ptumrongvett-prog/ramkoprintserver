import { useEffect, useMemo, useState } from 'react'
import type {
  BarcodeSymbology,
  DataRow,
  ElementType,
  LabelDocument,
  LabelElement,
} from './types/label'
import { createDefaultDocument, createElementAt, duplicateElement } from './lib/defaults'
import { buildRowData } from './lib/serial'
import { downloadBlob, exportPdf, exportPng } from './lib/exportLabel'
import { getTheme, setTheme, type RamkoTheme } from './lib/theme'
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
import type { LabelTemplate } from './lib/templates'
import { LabelCanvas } from './components/LabelCanvas'
import { Inspector } from './components/Inspector'
import { BatchPrintPanel } from './components/BatchPrintPanel'
import { BarcodePicker } from './components/BarcodePicker'
import { TemplateGallery } from './components/TemplateGallery'
import { CanvasToolbar } from './components/CanvasToolbar'
import { LayersPanel } from './components/LayersPanel'
import { ContextMenu } from './components/ContextMenu'
import { labelForSymbology } from './lib/barcodeCatalog'
import './App.css'

const ZOOM_MIN = 0.5
const ZOOM_MAX = 4
const ZOOM_STEP = 0.25

type LeftTab = 'design' | 'data'

export default function App() {
  const [history, setHistory] = useState<DocHistory>(() =>
    createHistory(createDefaultDocument()),
  )
  const doc = history.present
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [status, setStatus] = useState(
    'Click + Barcode, or pick a template — click any object to edit',
  )
  const [busy, setBusy] = useState(false)
  const [theme, setThemeState] = useState<RamkoTheme>(() => getTheme())
  const [snapOn, setSnapOn] = useState(true)
  const [gridOn, setGridOn] = useState(true)
  const [rulersOn] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [leftTab, setLeftTab] = useState<LeftTab>('design')
  const [clipboard, setClipboard] = useState<LabelElement | null>(null)
  const [canvasMenu, setCanvasMenu] = useState<{
    clientX: number
    clientY: number
    xMm: number
    yMm: number
    elementId: string | null
  } | null>(null)
  const [templateModal, setTemplateModal] = useState(false)
  const [barcodePickerOpen, setBarcodePickerOpen] = useState(false)
  const [barcodePickerMode, setBarcodePickerMode] = useState<'add' | 'edit'>(
    'add',
  )
  const [editFocusKey, setEditFocusKey] = useState(0)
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

  function applyTemplate(tpl: LabelTemplate) {
    const next = tpl.build()
    setHistory(createHistory(next))
    setSelectedId(null)
    setPreviewData(buildRowData(next, undefined, 0))
    setTemplateModal(false)
    setLeftTab('design')
    setStatus(`Template: ${tpl.name} — customize on the canvas`)
  }

  function addElement(type: ElementType, at?: { x: number; y: number }) {
    if (type === 'barcode' && !at) {
      setBarcodePickerMode('add')
      setBarcodePickerOpen(true)
      return
    }
    const el = createElementAt(type, doc.size, at)
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }))
    setSelectedId(el.id)
    if (type === 'text' || type === 'barcode') {
      setEditFocusKey((k) => k + 1)
    }
    setStatus(
      at
        ? `Added ${type} at cursor — edit on the right`
        : `Added ${type} — edit on the right`,
    )
  }

  function selectElement(id: string | null) {
    setSelectedId(id)
    if (id) setStatus('Editing selection — change values on the right')
  }

  /** Select and focus Inspector value field (layers list, click-to-edit). */
  function selectAndEdit(id: string) {
    setSelectedId(id)
    setEditFocusKey((k) => k + 1)
    setStatus('Editing selection — type to update live')
  }

  function requestEditFocus(id: string) {
    setSelectedId(id)
    setEditFocusKey((k) => k + 1)
    setStatus('Editing selection — type to update live')
  }

  function activateElement(id: string) {
    setSelectedId(id)
    const el = doc.elements.find((e) => e.id === id)
    if (el?.type === 'barcode') {
      setBarcodePickerMode('edit')
      setBarcodePickerOpen(true)
      setStatus('Choose barcode type')
    } else if (el?.type === 'image') {
      setStatus('Use Replace image on the right')
    } else {
      setStatus('Edit values on the right')
    }
  }

  function copySelected() {
    if (!selected) return
    setClipboard(structuredClone(selected))
    setStatus('Copied')
  }

  function pasteElement(at?: { x: number; y: number }) {
    if (!clipboard) {
      setStatus('Clipboard empty')
      return
    }
    const fresh = at
      ? (() => {
          const el = createElementAt(clipboard.type, doc.size, at)
          return {
            ...structuredClone(clipboard),
            id: el.id,
            x: el.x,
            y: el.y,
          } as LabelElement
        })()
      : duplicateElement(clipboard, doc.size, 4)
    setDoc((d) => ({ ...d, elements: [...d.elements, fresh] }))
    setSelectedId(fresh.id)
    setStatus(at ? 'Pasted at cursor' : 'Pasted')
  }

  function duplicateSelected() {
    if (!selected) return
    const copy = duplicateElement(selected, doc.size, 4)
    setDoc((d) => ({ ...d, elements: [...d.elements, copy] }))
    setSelectedId(copy.id)
    setClipboard(structuredClone(selected))
    setStatus('Duplicated')
  }

  function openBarcodePickerEdit() {
    setBarcodePickerMode('edit')
    setBarcodePickerOpen(true)
  }

  function handleBarcodePicked(
    symbology: BarcodeSymbology,
    option: BarcodeOption,
  ) {
    setBarcodePickerOpen(false)
    if (barcodePickerMode === 'edit' && selected?.type === 'barcode') {
      updateElement(selected.id, {
        symbology,
        humanReadable: option.humanReadable !== false,
      })
      setEditFocusKey((k) => k + 1)
      setStatus(`Symbology: ${option.label}`)
      return
    }
    const el = createElementAt('barcode', doc.size)
    if (el.type === 'barcode') {
      el.symbology = symbology
      el.humanReadable = option.humanReadable !== false
    }
    setDoc((d) => ({ ...d, elements: [...d.elements, el] }))
    setSelectedId(el.id)
    setEditFocusKey((k) => k + 1)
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
      setLeftTab('data')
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

  function bumpZoom(delta: number) {
    setZoom((z) =>
      Math.min(
        ZOOM_MAX,
        Math.max(ZOOM_MIN, Math.round((z + delta) * 100) / 100),
      ),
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
      if (mod && e.key === 'c') {
        e.preventDefault()
        copySelected()
        return
      }
      if (mod && e.key === 'v') {
        e.preventDefault()
        pasteElement()
        return
      }
      if (mod && e.key === 'd') {
        e.preventDefault()
        duplicateSelected()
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
  }, [selectedId, selected, clipboard])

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
  const selectionLabel = selected
    ? selected.type === 'barcode'
      ? labelForSymbology(selected.symbology)
      : selected.type === 'rect'
        ? 'Box'
        : selected.type
    : undefined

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
            <p>Barcode labels · templates · print</p>
          </div>
        </div>

        <div className="topbar-meta">
          <span className="doc-chip" title="Current label">
            {doc.name}
          </span>
          <span className="doc-chip muted">
            {doc.size.w.toFixed(0)}×{doc.size.h.toFixed(0)} mm · {doc.dpi} DPI
          </span>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setTemplateModal(true)}
          >
            New
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={handleSaveJson}
          >
            Save
          </button>
          <label className="btn btn-outline btn-sm file-btn">
            Open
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
            PNG
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={handleExportPdf}
          >
            PDF
          </button>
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
        </div>
      </header>

      <main className="workspace three">
        <aside className="panel left-rail">
          <div
            className="left-tabs segmented"
            role="tablist"
            aria-label="Left panel"
          >
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'design'}
              aria-pressed={leftTab === 'design'}
              onClick={() => setLeftTab('design')}
            >
              Build
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'data'}
              aria-pressed={leftTab === 'data'}
              onClick={() => setLeftTab('data')}
            >
              Data &amp; Print
            </button>
          </div>

          {leftTab === 'design' ? (
            <div className="left-tab-body">
              <TemplateGallery activeName={doc.name} onPick={applyTemplate} />
              <LayersPanel
                elements={doc.elements}
                selectedId={selectedId}
                onSelect={selectAndEdit}
                onAddBarcode={() => addElement('barcode')}
                onAdd={addElement}
              />
            </div>
          ) : (
            <div className="left-tab-body">
              <BatchPrintPanel
                doc={doc}
                onDocChange={updateDoc}
                onStatus={setStatus}
                onInsertField={insertField}
                onApplyBarcodeValue={(value) => {
                  if (selected?.type === 'barcode') {
                    updateElement(selected.id, { value })
                    setStatus('Applied GS1 string to barcode')
                  } else {
                    setStatus('Select a barcode first')
                    setLeftTab('design')
                  }
                }}
                onPreviewRow={(row) => {
                  if (row) setPreviewData(row)
                }}
              />
            </div>
          )}
        </aside>

        <section className="canvas-column" aria-label="Label canvas">
          <CanvasToolbar
            history={history}
            hasClipboard={Boolean(clipboard)}
            hasSelection={hasSelection}
            selectionLabel={selectionLabel}
            zoomPct={zoomPct}
            zoomMin={zoom <= ZOOM_MIN}
            zoomMax={zoom >= ZOOM_MAX}
            snapOn={snapOn}
            gridOn={gridOn}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onZoomOut={() => bumpZoom(-ZOOM_STEP)}
            onZoomIn={() => bumpZoom(ZOOM_STEP)}
            onZoomReset={() => setZoom(1)}
            onAddBarcode={() => addElement('barcode')}
            onAdd={addElement}
            onDuplicate={duplicateSelected}
            onPaste={() => pasteElement()}
            onDelete={deleteSelected}
            onToggleSnap={() => setSnapOn((v) => !v)}
            onToggleGrid={() => setGridOn((v) => !v)}
          />
          <LabelCanvas
            doc={doc}
            previewData={previewData}
            selectedId={selectedId}
            snapMm={snapOn ? 1 : 0}
            showGrid={gridOn}
            showRulers={rulersOn}
            zoom={zoom}
            editable
            onSelect={selectElement}
            onEditFocus={requestEditFocus}
            onUpdateElement={updateElement}
            onActivate={activateElement}
            onCanvasMenu={(info) => setCanvasMenu(info)}
          />
        </section>

        <Inspector
          doc={doc}
          selected={selected}
          editFocusKey={editFocusKey}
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

      {templateModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setTemplateModal(false)}
        >
          <div
            className="modal template-modal"
            role="dialog"
            aria-modal
            aria-labelledby="tpl-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="tpl-title">New label from template</h2>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => setTemplateModal(false)}
              >
                Close
              </button>
            </div>
            <div className="template-modal-body">
              <TemplateGallery onPick={applyTemplate} />
            </div>
          </div>
        </div>
      )}

      {canvasMenu && (
        <ContextMenu
          x={canvasMenu.clientX}
          y={canvasMenu.clientY}
          onClose={() => setCanvasMenu(null)}
        >
          <div className="cm-title">
            {canvasMenu.elementId ? 'Object' : 'Canvas'}
          </div>
          {!canvasMenu.elementId && (
            <>
              {(
                [
                  ['rect', 'Add box here'],
                  ['text', 'Add text here'],
                  ['barcode', 'Add barcode here'],
                  ['line', 'Add line here'],
                  ['image', 'Add image here'],
                  ['datetime', 'Add date/time here'],
                ] as const
              ).map(([type, label]) => (
                <button
                  key={type}
                  type="button"
                  className="cm-item"
                  onClick={() => {
                    addElement(type, {
                      x: canvasMenu.xMm,
                      y: canvasMenu.yMm,
                    })
                    setCanvasMenu(null)
                  }}
                >
                  {label}
                </button>
              ))}
            </>
          )}
          {canvasMenu.elementId && (
            <>
              <button
                type="button"
                className="cm-item"
                onClick={() => {
                  copySelected()
                  setCanvasMenu(null)
                }}
              >
                Copy
              </button>
              <button
                type="button"
                className="cm-item"
                onClick={() => {
                  duplicateSelected()
                  setCanvasMenu(null)
                }}
              >
                Duplicate
              </button>
              <button
                type="button"
                className="cm-item danger"
                onClick={() => {
                  deleteSelected()
                  setCanvasMenu(null)
                }}
              >
                Delete
              </button>
            </>
          )}
          <button
            type="button"
            className="cm-item"
            disabled={!clipboard}
            onClick={() => {
              pasteElement({ x: canvasMenu.xMm, y: canvasMenu.yMm })
              setCanvasMenu(null)
            }}
          >
            Paste here
          </button>
        </ContextMenu>
      )}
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
