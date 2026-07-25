import { useEffect, useMemo, useRef, useState } from 'react'
import type { BarcodeSymbology } from '../types/label'
import {
  planAssetsFromScan,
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
   * When true (default), intelligently place detected assets on the canvas.
   * When false, only "Use value" (fill the calling field).
   */
  allowPlace?: boolean
  onClose: () => void
  /** Place one or more planned assets on the label. */
  onPlaceAssets?: (assets: DetectedAsset[]) => void
  onUse: (
    value: string,
    symbology: BarcodeSymbology | undefined,
    mode: ScanUseMode,
  ) => void
}

type Phase = 'idle' | 'camera' | 'scanning' | 'result' | 'error'

/**
 * Scan a barcode from an uploaded photo or the camera, then intelligently
 * create canvas assets: decoded symbol → barcode; OCR words → text;
 * digit-only OCR → barcode. Confirmed decode auto-places; OCR asks once.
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
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const autoPlacedRef = useRef(false)
  const initialScannedRef = useRef<string | null>(null)

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }

  useEffect(() => {
    if (!open) {
      stopCamera()
      setPhase('idle')
      setPreview('')
      setResult(null)
      setValue('')
      setError('')
      setCopied(false)
      autoPlacedRef.current = false
      initialScannedRef.current = null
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

  const plan = useMemo(() => {
    if (!result?.text) return [] as DetectedAsset[]
    // Keep planned barcode value in sync with the edited primary value.
    const assets = planAssetsFromScan(result, value)
    return assets
  }, [result, value])

  useEffect(() => {
    if (!open || !initialImage) return
    if (initialScannedRef.current === initialImage) return
    initialScannedRef.current = initialImage
    setPhase('scanning')
    setPreview(initialImage)
    setError('')
    setCopied(false)
    autoPlacedRef.current = false
    let alive = true
    void scanImage(initialImage)
      .then((res) => {
        if (!alive) return
        setResult(res)
        setValue(res.text)
        if (res.text) setPhase('result')
        else {
          setError('Nothing readable found. Try a sharper, closer image.')
          setPhase('error')
        }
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
  }, [open, initialImage])

  // Auto-place when we got a real barcode decode (high confidence).
  useEffect(() => {
    if (!allowPlace || !onPlaceAssets) return
    if (phase !== 'result' || !result || result.source !== 'barcode') return
    if (autoPlacedRef.current) return
    if (plan.length === 0) return
    autoPlacedRef.current = true
    const timer = window.setTimeout(() => {
      onPlaceAssets(plan)
      onUse(value.trim() || result.text, result.symbology, 'place')
      onClose()
    }, 450)
    return () => window.clearTimeout(timer)
  }, [allowPlace, onPlaceAssets, phase, result, plan, value, onUse, onClose])

  if (!open) return null

  async function runScan(source: string | HTMLVideoElement, previewUrl: string) {
    setPhase('scanning')
    setError('')
    setCopied(false)
    autoPlacedRef.current = false
    setPreview(previewUrl)
    try {
      const res = await scanImage(source)
      setResult(res)
      setValue(res.text)
      if (!res.text) {
        setError('Nothing readable found. Try a sharper, closer photo.')
        setPhase('error')
      } else {
        setPhase('result')
      }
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

  function placeNow() {
    if (!plan.length || !onPlaceAssets) return
    autoPlacedRef.current = true
    onPlaceAssets(plan)
    onUse(value.trim(), result?.symbology, 'place')
    onClose()
  }

  function copyValue() {
    const trimmed = value.trim()
    if (!trimmed) return
    void navigator.clipboard?.writeText(trimmed).then(() => {
      setCopied(true)
      onUse(trimmed, result?.symbology, 'copy')
    })
  }

  const badge =
    result?.source === 'barcode'
      ? { text: 'Decoded barcode — placing…', cls: 'scan-badge scan-badge-ok' }
      : { text: 'Read digits (OCR)', cls: 'scan-badge scan-badge-ocr' }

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
            Scan barcode{target ? ` → ${target}` : ''}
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
              <video
                ref={videoRef}
                className="scan-video"
                playsInline
                muted
              />
            ) : preview ? (
              <img className="scan-preview" src={preview} alt="Scan preview" />
            ) : (
              <div className="scan-placeholder hint">
                Upload a photo or use the camera. Detected barcodes become
                barcode assets; readable text becomes text assets — placed on
                the label automatically when the decode is solid.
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

          {result && result.text && (
            <div className="scan-result">
              <div className="scan-result-head">
                <span className={badge.cls}>{badge.text}</span>
                {result.source === 'barcode' && result.symbology && (
                  <span className="hint">{result.symbology}</span>
                )}
                {result.source === 'ocr' &&
                  typeof result.confidence === 'number' && (
                    <span className="hint">
                      {result.confidence}% confidence — verify then place
                    </span>
                  )}
              </div>

              <label className="scan-value-field">
                <span className="hint">Primary value (edit if needed)</span>
                <input
                  type="text"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  autoFocus={result.source === 'ocr'}
                />
              </label>

              {result.source === 'ocr' &&
                result.candidates &&
                result.candidates.length > 1 && (
                  <div className="scan-candidates">
                    <span className="hint">
                      Other readings (click to use as the main value):
                    </span>
                    {result.candidates.slice(0, 6).map((c) => (
                      <button
                        key={c}
                        type="button"
                        className="chip"
                        onClick={() => setValue(c)}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                )}

              {allowPlace && plan.length > 0 && (
                <div className="scan-plan">
                  <span className="hint">Will create on the label:</span>
                  <ul className="scan-plan-list">
                    {plan.map((a, i) => (
                      <li key={`${a.kind}-${i}`}>
                        <strong>
                          {a.kind === 'barcode'
                            ? `Barcode (${a.symbology})`
                            : 'Text'}
                        </strong>
                        <span className="scan-plan-value">
                          {a.value.slice(0, 48)}
                          {a.value.length > 48 ? '…' : ''}
                        </span>
                        <span className="hint">{a.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="scan-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          {allowPlace && (
            <>
              <button
                type="button"
                className="btn"
                disabled={!value.trim()}
                onClick={copyValue}
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!plan.length}
                onClick={placeNow}
              >
                {result?.source === 'barcode'
                  ? 'Place now'
                  : `Place ${plan.length} asset${plan.length === 1 ? '' : 's'}`}
              </button>
            </>
          )}
          {!allowPlace && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!value.trim()}
              onClick={() => {
                onUse(value.trim(), result?.symbology, 'fill')
                onClose()
              }}
            >
              Use value
            </button>
          )}
          {allowPlace && target && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!value.trim()}
              onClick={() => {
                onUse(value.trim(), result?.symbology, 'fill')
                onClose()
              }}
            >
              Fill field
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}
