import { useEffect, useRef, useState } from 'react'
import type { BarcodeSymbology } from '../types/label'
import { scanImage, type ScanResult } from '../lib/scan'

export type ScanUseMode = 'fill' | 'text' | 'barcode' | 'copy'

type Props = {
  open: boolean
  /** Optional label shown in the header (e.g. the field name being filled). */
  target?: string
  /**
   * When true (default), show "Add as text" / "Add as barcode" / "Copy" so the
   * result lands on the canvas as a new asset. When false, only "Use value"
   * (fill the calling field).
   */
  allowPlace?: boolean
  onClose: () => void
  onUse: (
    value: string,
    symbology: BarcodeSymbology | undefined,
    mode: ScanUseMode,
  ) => void
}

type Phase = 'idle' | 'camera' | 'scanning' | 'result' | 'error'

/**
 * Scan a barcode from an uploaded photo or the camera. Decodes the symbol when
 * possible; otherwise OCRs the printed digits so the value is filled in either
 * way. The user can place the result on the canvas as text/barcode, copy it, or
 * fill the field that opened the dialog.
 */
export function ScanDialog({
  open,
  target,
  allowPlace = true,
  onClose,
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
    setCopied(false)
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

  function apply(mode: ScanUseMode) {
    const trimmed = value.trim()
    if (!trimmed) return
    if (mode === 'copy') {
      void navigator.clipboard?.writeText(trimmed).then(() => {
        setCopied(true)
        onUse(trimmed, result?.symbology, 'copy')
      })
      return
    }
    onUse(trimmed, result?.symbology, mode)
    onClose()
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
                can’t be decoded, the printed digits are read instead. Then add
                the value as a text or barcode on the label.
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
                      {result.confidence}% confidence — verify the digits
                    </span>
                  )}
              </div>
              <label className="scan-value-field">
                <span className="hint">Scanned text (edit before placing)</span>
                <input
                  type="text"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  autoFocus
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
              <p className="hint scan-place-hint">
                {allowPlace
                  ? 'Choose where it goes: on the label as text or barcode, copy to paste later, or fill the field that opened this.'
                  : 'Use value fills the field you were editing.'}
              </p>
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
                onClick={() => apply('copy')}
                title="Copy to clipboard so you can paste as a new asset"
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={!value.trim()}
                onClick={() => apply('text')}
              >
                Add as text
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!value.trim()}
                onClick={() => apply('barcode')}
              >
                Add as barcode
              </button>
            </>
          )}
          {!allowPlace && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!value.trim()}
              onClick={() => apply('fill')}
            >
              Use value
            </button>
          )}
          {allowPlace && target && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!value.trim()}
              onClick={() => apply('fill')}
            >
              Fill field
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}
