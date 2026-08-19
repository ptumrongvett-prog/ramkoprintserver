import { useState } from 'react'
import {
  submitCloudBugReport,
  type BugCategory,
} from '../lib/cloudBugReports'
import { stationName } from '../lib/relay'

export type ReportBugContext = {
  user?: string
  role?: string
  templateName?: string
  templateId?: string
  part?: string
}

type Props = {
  context?: ReportBugContext
  /** Compact topbar style vs full-width login footer. */
  variant?: 'topbar' | 'login'
  onStatus?: (msg: string) => void
  className?: string
}

const CATEGORIES: { id: BugCategory; label: string }[] = [
  { id: 'print', label: 'Print / printer' },
  { id: 'layout', label: 'Label layout' },
  { id: 'parts', label: 'Part # / PNAME' },
  { id: 'login', label: 'Sign-in' },
  { id: 'other', label: 'Other' },
]

export function ReportBugButton({
  context,
  variant = 'topbar',
  onStatus,
  className,
}: Props) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [category, setCategory] = useState<BugCategory>('print')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sentId, setSentId] = useState('')

  async function send() {
    const text = message.trim()
    if (!text) {
      setError('Please describe what went wrong')
      return
    }
    setBusy(true)
    setError('')
    try {
      const id = await submitCloudBugReport({
        message: text,
        category,
        station: stationName(),
        user: context?.user || 'unknown',
        role: context?.role,
        templateName: context?.templateName,
        templateId: context?.templateId,
        part: context?.part,
        pageUrl: typeof location !== 'undefined' ? location.href : '',
        userAgent:
          typeof navigator !== 'undefined' ? navigator.userAgent : '',
      })
      setSentId(id)
      setMessage('')
      onStatus?.('Bug report sent — thank you')
    } catch (err) {
      const why =
        err instanceof Error ? err.message : 'Could not send bug report'
      setError(why)
      onStatus?.(why)
    } finally {
      setBusy(false)
    }
  }

  function close() {
    setOpen(false)
    setError('')
    setSentId('')
  }

  const btnClass =
    variant === 'login'
      ? 'btn btn-outline'
      : 'btn btn-outline btn-sm'

  return (
    <>
      <button
        type="button"
        className={`${btnClass}${className ? ` ${className}` : ''}`}
        onClick={() => {
          setOpen(true)
          setSentId('')
          setError('')
        }}
        title="Send a short bug report to the plant cloud log"
      >
        Report bug
      </button>

      {open && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={close}
        >
          <div
            className="modal report-bug-modal"
            role="dialog"
            aria-modal
            aria-labelledby="report-bug-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="report-bug-title">Report a bug</h2>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={close}
              >
                Close
              </button>
            </div>

            {sentId ? (
              <div className="report-bug-body">
                <p className="report-bug-ok" role="status">
                  Sent. Admins can see it under <strong>Govern → Bugs</strong>.
                </p>
                <p className="muted small">
                  Station: {stationName()}
                  {context?.templateName
                    ? ` · Label: ${context.templateName}`
                    : ''}
                </p>
                <div className="modal-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={close}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <div className="report-bug-body">
                <p className="muted small">
                  Short note is enough — we attach station, label, and browser
                  automatically. Needs plant internet (Firestore).
                </p>
                <label className="field-stack">
                  Category
                  <select
                    className="input"
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as BugCategory)
                    }
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-stack">
                  What happened?
                  <textarea
                    className="input report-bug-textarea"
                    rows={5}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Example: Printed 83470 but PNAME showed FRM R instead of FRM L"
                    maxLength={2000}
                    autoFocus
                  />
                </label>
                {(context?.templateName || context?.user) && (
                  <p className="muted small">
                    {context.user ? `From: ${context.user}` : null}
                    {context.user && context.templateName ? ' · ' : null}
                    {context.templateName
                      ? `Label: ${context.templateName}`
                      : null}
                  </p>
                )}
                {error && <p className="login-error">{error}</p>}
                <div className="modal-actions">
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={close}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void send()}
                    disabled={busy || !message.trim()}
                  >
                    {busy ? 'Sending…' : 'Send report'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
