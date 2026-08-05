import { useEffect, useMemo, useState } from 'react'
import type { DataRow, LabelDocument } from '../types/label'
import { exportPng } from '../lib/exportLabel'
import {
  DEFAULT_FILE_ROOT,
  sizeFolderFromMm,
} from '../lib/fileArchive'
import { EXPECTED_SIZE_FOLDERS } from '../lib/seedDefaultPack'
import { formatSizeInches } from '../lib/import/btw'

export type SaveTemplateMode = 'save' | 'saveAs'

type Props = {
  open: boolean
  mode?: SaveTemplateMode
  doc: LabelDocument
  previewData: DataRow
  busy?: boolean
  onClose: () => void
  onConfirm: (opts: {
    filename: string
    sizeFolder: string
    /** Display / serial name stored inside the .ramko.json */
    labelName: string
    /** Also publish to master as Controlled — shared never-repeat serials. */
    publishControlled: boolean
    saveAs: boolean
  }) => void | Promise<void>
}

function slug(name: string): string {
  return name.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '') || 'label'
}

function stemFromFilename(filename: string): string {
  return filename
    .trim()
    .replace(/\.ramko\.json$/i, '')
    .replace(/\.json$/i, '')
}

function suggestSaveAsName(name: string): string {
  const base = name.trim() || 'label'
  if (/\bcopy\b/i.test(base)) return base
  return `${base}-copy`
}

export function SaveTemplateDialog({
  open,
  mode = 'save',
  doc,
  previewData,
  busy = false,
  onClose,
  onConfirm,
}: Props) {
  const saveAs = mode === 'saveAs'
  const suggestedFolder = sizeFolderFromMm(doc.size.w, doc.size.h)
  const sizeOptions = useMemo(() => {
    const set = new Set<string>([...EXPECTED_SIZE_FOLDERS, suggestedFolder])
    return [...set]
  }, [suggestedFolder])

  const [sizeFolder, setSizeFolder] = useState(suggestedFolder)
  const [labelName, setLabelName] = useState(doc.name)
  const [filename, setFilename] = useState(`${slug(doc.name)}.ramko.json`)
  const [filenameTouched, setFilenameTouched] = useState(false)
  const [publishControlled, setPublishControlled] = useState(() =>
    Boolean(doc.serial),
  )
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState('')
  const [previewBusy, setPreviewBusy] = useState(false)
  const hasSerial = Boolean(doc.serial)

  useEffect(() => {
    if (!open) return
    const nextName = saveAs ? suggestSaveAsName(doc.name) : doc.name
    setSizeFolder(suggestedFolder)
    setLabelName(nextName)
    setFilename(`${slug(nextName)}.ramko.json`)
    setFilenameTouched(false)
    setPublishControlled(Boolean(doc.serial))
  }, [open, mode, saveAs, doc.name, doc.serial, suggestedFolder])

  useEffect(() => {
    if (!open) {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return null
      })
      setPreviewError('')
      return
    }
    let cancelled = false
    let objectUrl: string | null = null
    setPreviewBusy(true)
    setPreviewError('')
    void exportPng(doc, previewData)
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setPreviewUrl(objectUrl)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setPreviewError(
          err instanceof Error ? err.message : 'Could not render preview',
        )
      })
      .finally(() => {
        if (!cancelled) setPreviewBusy(false)
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [open, doc, previewData])

  if (!open) return null

  const destHint = `${DEFAULT_FILE_ROOT}\\templates\\${sizeFolder}\\`
  const sameAsOpen =
    saveAs &&
    slug(labelName).toLowerCase() === slug(doc.name).toLowerCase() &&
    sizeFolder === suggestedFolder

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div
        className="modal save-template-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-template-title"
      >
        <div className="modal-header">
          <h2 id="save-template-title">
            {saveAs ? 'Save as new template' : 'Save template'}
          </h2>
          <button
            type="button"
            className="btn btn-subtle btn-sm"
            disabled={busy}
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div className="save-template-body">
          <div className="save-template-preview">
            <div className="save-template-preview-frame">
              {previewBusy && (
                <p className="hint">Rendering label preview…</p>
              )}
              {!previewBusy && previewError && (
                <p className="login-error">{previewError}</p>
              )}
              {!previewBusy && previewUrl && (
                <img
                  src={previewUrl}
                  alt={`Preview of ${doc.name}`}
                  className="save-template-preview-img"
                />
              )}
            </div>
            <p className="hint save-template-size-meta">
              Label size {formatSizeInches(doc.size.w, doc.size.h)} ·{' '}
              {doc.size.w.toFixed(1)}×{doc.size.h.toFixed(1)} mm · {doc.dpi} dpi
            </p>
          </div>

          <div className="save-template-form">
            {saveAs && (
              <p className="hint save-template-saveas-lead">
                Keeps the current layout. Give the copy a new Part / label name
                — the original file stays unchanged.
              </p>
            )}

            <label className="field-stack">
              Label name
              <input
                className="input"
                value={labelName}
                disabled={busy}
                autoFocus={saveAs}
                placeholder={saveAs ? 'e.g. 1035288-00-P' : doc.name}
                onChange={(e) => {
                  const next = e.target.value
                  setLabelName(next)
                  if (!filenameTouched) {
                    setFilename(`${slug(next || 'label')}.ramko.json`)
                  }
                }}
              />
            </label>

            <label className="field-stack">
              File name
              <input
                className="input"
                value={filename}
                disabled={busy}
                onChange={(e) => {
                  setFilenameTouched(true)
                  setFilename(e.target.value)
                }}
              />
            </label>

            <fieldset className="save-template-sizes" disabled={busy}>
              <legend>Save into size folder</legend>
              <p className="hint">
                Suggested from this label: <strong>{suggestedFolder}</strong>
              </p>
              <div className="save-template-size-grid">
                {sizeOptions.map((folder) => (
                  <label
                    key={folder}
                    className={
                      sizeFolder === folder
                        ? 'save-template-size-option is-selected'
                        : 'save-template-size-option'
                    }
                  >
                    <input
                      type="radio"
                      name="size-folder"
                      value={folder}
                      checked={sizeFolder === folder}
                      onChange={() => setSizeFolder(folder)}
                    />
                    <span>{folder}</span>
                    {folder === suggestedFolder ? (
                      <em className="hint">current</em>
                    ) : null}
                  </label>
                ))}
              </div>
            </fieldset>

            <label className="field-stack">
              Or type another folder name
              <input
                className="input"
                value={sizeFolder}
                disabled={busy}
                onChange={(e) =>
                  setSizeFolder(
                    e.target.value.trim().replace(/[<>:"|?*\\/]/g, '_') ||
                      suggestedFolder,
                  )
                }
                placeholder="e.g. 4x2"
              />
            </label>

            <p className="hint save-template-dest">
              Destination
              <br />
              <code>
                {destHint}
                {filename.trim() || 'label.ramko.json'}
              </code>
            </p>

            {sameAsOpen && (
              <p className="hint warn-hint" role="status">
                Choose a different label name so you do not overwrite the open
                template.
              </p>
            )}

            <label className="check-row save-template-controlled">
              <input
                type="checkbox"
                checked={publishControlled && hasSerial}
                disabled={busy || !hasSerial}
                onChange={(e) => setPublishControlled(e.target.checked)}
              />
              <span>
                <strong>Controlled serials</strong> — publish to master so every
                station prints the next number (never repeat). Requires
                Auto-increment on.
                {!hasSerial ? (
                  <>
                    {' '}
                    <em className="hint">Turn on Auto-increment first.</em>
                  </>
                ) : null}
              </span>
            </label>
          </div>
        </div>

        <div className="modal-actions save-template-actions">
          <button
            type="button"
            className="btn btn-subtle"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              busy ||
              !filename.trim() ||
              !sizeFolder.trim() ||
              !labelName.trim() ||
              sameAsOpen
            }
            onClick={() => {
              const name = filename.trim().endsWith('.ramko.json')
                ? filename.trim()
                : `${filename.trim().replace(/\.json$/i, '')}.ramko.json`
              const label =
                labelName.trim() || stemFromFilename(name) || 'label'
              const payload = {
                filename: name,
                sizeFolder: sizeFolder.trim(),
                labelName: label,
                publishControlled: publishControlled && hasSerial,
                saveAs,
              }
              // Close first — never leave the modal stuck on a hung share/cloud write.
              onClose()
              void Promise.resolve(onConfirm(payload)).catch(() => {
                /* status bar shows the error */
              })
            }}
          >
            {busy
              ? 'Saving…'
              : saveAs
                ? publishControlled && hasSerial
                  ? 'Save as + Controlled'
                  : 'Save as new'
                : publishControlled && hasSerial
                  ? 'Save + publish Controlled'
                  : 'Save to share'}
          </button>
        </div>
      </div>
    </div>
  )
}
