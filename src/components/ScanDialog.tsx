import { useEffect, useRef, useState } from 'react'
import type { BarcodeSymbology } from '../types/label'
import {
  coerceSymbologyForValue,
  guessSymbologyFromText,
  checklistItemsFromScan,
  scanImage,
  type DetectedAsset,
  type ScanResult,
} from '../lib/scan'

export type ScanUseMode = 'fill' | 'copy' | 'place'

type Props = {
  open: boolean
  /** Existing image asset to scan immediately when the dialog opens. */
  initialImage?: string
  /** Optional label shown in the header (e.g. the field name being filled). */
  target?: string
  /**
   * When true (default), let the user select detected items and place them.
   * When false, only "Use value" (fill the calling field).
   */
  allowPlace?: boolean
  onClose: () => void
  /** Place the items the user selected. */
  onPlaceAssets?: (assets: DetectedAsset[]) => void
  onUse: (
    value: string,
    symbology: BarcodeSymbology | undefined,
    mode: ScanUseMode,
  ) => void
}

type Phase = 'idle' | 'camera' | 'scanning' | 'result' | 'error'

type DetectItem = {
  id: string
  value: string
  kind: 'text' | 'barcode'
  symbology?: BarcodeSymbology
  selected: boolean
}

let itemSeq = 0

/**
 * Scan a barcode/photo, then show every readable word as a checklist. Nothing
 * is placed automatically — the user ticks what they want and chooses Text vs
 * Barcode per word, then presses Place. Decoded barcodes stay one item.
 */
export function ScanDialog({
  open,
  initialImage,
  target,
  allowPlace = true,
  onClose,
  onPlaceAssets,
  onUse,
}: Props) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [preview, setPreview] = useState<string>('')
  const [result, setResult] = useState<ScanResult | null>(null)
  const [items, setItems] = useState<DetectItem[]>([])
  const [fillValue, setFillValue] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const initialScannedRef = useRef<string | null>(null)

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }

  function resetState() {
    setPhase('idle')
    setPreview('')
    setResult(null)
    setItems([])
    setFillValue('')
    setError('')
    setCopied(false)
    initialScannedRef.current = null
  }

  useEffect(() => {
    if (!open) {
      stopCamera()
      resetState()
    }
  }, [open])

  useEffect(() => {
    return () => stopCamera()
  }, [])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  /** Build the checklist from a scan — one row per OCR word; barcodes stay whole. */
  function itemsFromResult(res: ScanResult): DetectItem[] {
    return checklistItemsFromScan(res).map((item) => ({
      id: `d${itemSeq++}`,
      value: item.value,
      kind: item.kind,
      symbology: item.symbology,
      selected: false,
    }))
  }

  function applyResult(res: ScanResult) {
    setResult(res)
    setFillValue(res.text)
    if (res.text) {
      setItems(itemsFromResult(res))
      setPhase('result')
    } else {
      setError('Nothing readable found. Try a sharper, closer image.')
      setPhase('error')
    }
  }

  useEffect(() => {
    if (!open || !initialImage) return
    if (initialScannedRef.current === initialImage) return
    initialScannedRef.current = initialImage
    setPhase('scanning')
    setPreview(initialImage)
    setError('')
    setCopied(false)
    let alive = true
    void scanImage(initialImage)
      .then((res) => {
        if (alive) applyResult(res)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setError(
          err instanceof Error ? err.message : 'Scan failed. Please try again.',
        )
        setPhase('error')
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialImage])

  if (!open) return null

  async function runScan(source: string | HTMLVideoElement, previewUrl: string) {
    setPhase('scanning')
    setError('')
    setCopied(false)
    setPreview(previewUrl)
    try {
      applyResult(await scanImage(source))
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Scan failed. Please try again.',
      )
      setPhase('error')
    }
  }

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    stopCamera()
    const url = URL.createObjectURL(file)
    await runScan(url, url)
    URL.revokeObjectURL(url)
  }

  async function startCamera() {
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      })
      streamRef.current = stream
      setPhase('camera')
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          videoRef.current.play().catch(() => {})
        }
      })
    } catch {
      setError('Camera unavailable. Upload a photo instead.')
      setPhase('error')
    }
  }

  async function captureFromCamera() {
    const video = videoRef.current
    if (!video) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth || 640
    canvas.height = video.videoHeight || 480
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/png')
    stopCamera()
    await runScan(url, url)
  }

  function applyKind(it: DetectItem, kind: 'text' | 'barcode'): DetectItem {
    if (kind === 'barcode') {
      return {
        ...it,
        kind,
        symbology: coerceSymbologyForValue(
          it.value,
          it.symbology ?? guessSymbologyFromText(it.value),
        ),
      }
    }
    return { ...it, kind, symbology: undefined }
  }

  function patchItem(id: string, patch: Partial<DetectItem>) {
    setItems((prev) => {
      const target = prev.find((it) => it.id === id)
      // Kind changes on a checked row apply to every checked row when more
      // than one is selected. Value edits stay per-row.
      const broadcastKind =
        patch.kind !== undefined &&
        target?.selected === true &&
        prev.filter((it) => it.selected).length > 1

      return prev.map((it) => {
        if (broadcastKind) {
          if (!it.selected) return it
          return applyKind(it, patch.kind!)
        }
        if (it.id !== id) return it
        if (patch.kind !== undefined) {
          return applyKind({ ...it, ...patch, kind: patch.kind }, patch.kind)
        }
        const next = { ...it, ...patch }
        if (next.kind === 'barcode') {
          next.symbology = coerceSymbologyForValue(
            next.value,
            next.symbology ?? guessSymbologyFromText(next.value),
          )
        } else {
          next.symbology = undefined
        }
        return next
      })
    })
  }

  const selectedItems = items.filter((it) => it.selected && it.value.trim())

  function placeSelected() {
    if (!onPlaceAssets || selectedItems.length === 0) return
    const assets: DetectedAsset[] = selectedItems.map((it) =>
      it.kind === 'barcode'
        ? {
            kind: 'barcode',
            value: it.value.trim(),
            symbology: coerceSymbologyForValue(it.value, it.symbology),
            reason: 'Chosen from scan',
          }
        : { kind: 'text', value: it.value.trim(), reason: 'Chosen from scan' },
    )
    onPlaceAssets(assets)
    onUse(assets[0]?.value ?? '', undefined, 'place')
    onClose()
  }

  function copyAll() {
    const text = (selectedItems.length ? selectedItems : items)
      .map((it) => it.value.trim())
      .filter(Boolean)
      .join('\n')
    if (!text) return
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true)
      onUse(text, undefined, 'copy')
    })
  }

  const badge =
    result?.source === 'barcode'
      ? { text: 'Decoded barcode', cls: 'scan-badge scan-badge-ok' }
      : { text: 'Read text (OCR)', cls: 'scan-badge scan-badge-ocr' }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal scan-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-dialog-title"
      >
        <header className="modal-header">
          <h2 id="scan-dialog-title">
            Scan / OCR{target ? ` → ${target}` : ''}
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close"
          >
            Close
          </button>
        </header>

        <div className="scan-body">
          <div className="scan-stage">
            {phase === 'camera' ? (
              <video ref={videoRef} className="scan-video" playsInline muted />
            ) : preview ? (
              <img className="scan-preview" src={preview} alt="Scan preview" />
            ) : (
              <div className="scan-placeholder hint">
                Upload a photo or use the camera. Nothing is added to the label
                until you check the words you want below.
              </div>
            )}
            {phase === 'scanning' && (
              <div className="scan-overlay">Scanning…</div>
            )}
          </div>

          <div className="scan-controls">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={onPickFile}
            />
            <button
              type="button"
              className="btn"
              onClick={() => fileRef.current?.click()}
              disabled={phase === 'scanning'}
            >
              Upload photo
            </button>
            {phase === 'camera' ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={captureFromCamera}
              >
                Capture
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={startCamera}
                disabled={phase === 'scanning'}
              >
                Use camera
              </button>
            )}
          </div>

          {error && <p className="scan-error">{error}</p>}

          {/* Fill-a-field mode: single value only */}
          {!allowPlace && result && result.text && (
            <div className="scan-result">
              <div className="scan-result-head">
                <span className={badge.cls}>{badge.text}</span>
              </div>
              <label className="scan-value-field">
                <span className="hint">Value (edit if needed)</span>
                <input
                  type="text"
                  value={fillValue}
                  onChange={(e) => setFillValue(e.target.value)}
                  autoFocus
                />
              </label>
              {items.length > 1 && (
                <div className="scan-candidates">
                  <span className="hint">Other readings:</span>
                  {items.slice(0, 6).map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      className="chip"
                      onClick={() => setFillValue(it.value)}
                    >
                      {it.value}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Place mode: pick exactly what you want */}
          {allowPlace && items.length > 0 && (
            <div className="scan-result">
              <div className="scan-result-head">
                <span className={badge.cls}>{badge.text}</span>
                <span className="hint">
                  Check what to add · Text/Barcode on a checked row applies to
                  all checked
                </span>
              </div>

              <div className="scan-pick-actions">
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() =>
                    setItems((prev) =>
                      prev.map((it) => ({ ...it, selected: true })),
                    )
                  }
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() =>
                    setItems((prev) =>
                      prev.map((it) => ({ ...it, selected: false })),
                    )
                  }
                >
                  Select none
                </button>
                {selectedItems.length > 1 && (
                  <span className="hint scan-pick-bulk-hint">
                    Kind change applies to {selectedItems.length} checked
                  </span>
                )}
              </div>

              <ul className="scan-pick-list">
                {items.map((it) => (
                  <li
                    key={it.id}
                    className={`scan-pick-row${it.selected ? ' is-on' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={it.selected}
                      onChange={(e) =>
                        patchItem(it.id, { selected: e.target.checked })
                      }
                      aria-label={`Add ${it.value}`}
                    />
                    <input
                      type="text"
                      className="input scan-pick-value"
                      value={it.value}
                      onChange={(e) => patchItem(it.id, { value: e.target.value })}
                    />
                    <select
                      className="input scan-pick-kind"
                      value={it.kind}
                      onChange={(e) =>
                        patchItem(it.id, {
                          kind: e.target.value as 'text' | 'barcode',
                        })
                      }
                      title={
                        it.selected && selectedItems.length > 1
                          ? `Applies to all ${selectedItems.length} checked items`
                          : it.kind === 'barcode'
                            ? `Will encode as ${it.symbology ?? 'code128'}`
                            : 'Plain text on the label'
                      }
                    >
                      <option value="text">Text</option>
                      <option value="barcode">
                        Barcode
                        {it.symbology && it.kind === 'barcode'
                          ? ` (${it.symbology})`
                          : ''}
                      </option>
                    </select>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <footer className="scan-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>

          {allowPlace ? (
            <>
              <button
                type="button"
                className="btn"
                disabled={items.length === 0}
                onClick={copyAll}
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={selectedItems.length === 0}
                onClick={placeSelected}
              >
                {selectedItems.length === 0
                  ? 'Select items to add'
                  : `Add ${selectedItems.length} selected`}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!fillValue.trim()}
              onClick={() => {
                onUse(fillValue.trim(), result?.symbology, 'fill')
                onClose()
              }}
            >
              Use value
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}
