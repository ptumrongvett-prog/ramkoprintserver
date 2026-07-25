import { useEffect, useRef, useState } from 'react'
import type { BarcodeSymbology } from '../types/label'
import { scanImage, type ScanResult } from '../lib/scan'

type Props = {
  open: boolean
  /** Optional label shown in the header (e.g. the field name being filled). */
  target?: string
  onClose: () => void
  onUse: (value: string, symbology?: BarcodeSymbology) => void
}

type Phase = 'idle' | 'camera' | 'scanning' | 'result' | 'error'

/**
 * Scan a barcode from an uploaded photo or the camera. Decodes the symbol when
 * possible; otherwise OCRs the printed digits so the value is filled in either
 * way. The user can always correct the value before using it.
 */
export function ScanDialog({ open, target, onClose, onUse }: Props) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [preview, setPreview] = useState<string>('')
  const [result, setResult] = useState<ScanResult | null>(null)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)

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

  if (!open) return null

  async function runScan(source: string | HTMLVideoElement, previewUrl: string) {
    setPhase('scanning')
    setError('')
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
      // Wait a tick so the video element mounts.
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

  const badge =
    result?.source === 'barcode'
      ? { text: 'Decoded barcode', cls: 'scan-badge scan-badge-ok' }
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
          {/* Preview / camera area */}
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
                Upload a photo of the barcode, or use your camera. If the code
                can’t be decoded, the printed digits are read instead.
              </div>
            )}
            {phase === 'scanning' && (
              <div className="scan-overlay">Scanning…</div>
            )}
          </div>

          {/* Controls */}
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

          {/* Result */}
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
                      {result.confidence}% confidence — verify the digits
                    </span>
                  )}
              </div>
              <label className="scan-value-field">
                <span className="hint">Value</span>
                <input
                  type="text"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
              </label>
              {result.source === 'ocr' &&
                result.candidates &&
                result.candidates.length > 1 && (
                  <div className="scan-candidates">
                    <span className="hint">Other readings:</span>
                    {result.candidates.slice(0, 5).map((c) => (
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
            </div>
          )}
        </div>

        <footer className="scan-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!value.trim()}
            onClick={() => {
              onUse(value.trim(), result?.symbology)
              onClose()
            }}
          >
            Use value
          </button>
        </footer>
      </div>
    </div>
  )
}
