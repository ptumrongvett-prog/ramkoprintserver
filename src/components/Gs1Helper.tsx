import { useMemo, useState } from 'react'
import {
  buildGs1String,
  GS1_AIS,
  validateGs1String,
  type Gs1Part,
} from '../lib/gs1'

type Props = {
  sampleData: Record<string, string>
  onApplyToBarcode: (value: string) => void
  onStatus: (msg: string) => void
}

const EMPTY: Record<string, string> = {
  '01': '',
  '10': '',
  '17': '',
  '21': '',
}

export function Gs1Helper({ sampleData, onApplyToBarcode, onStatus }: Props) {
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...EMPTY,
    '01': sampleData.gtin || '',
    '10': sampleData.lot || '',
    '17': '',
    '21': sampleData.serial || '',
  }))
  const [validateInput, setValidateInput] = useState('')

  const built = useMemo(() => {
    const parts: Gs1Part[] = GS1_AIS.filter((a) =>
      ['01', '10', '17', '21', '11', '15', '30', '37'].includes(a.ai),
    )
      .map((a) => ({ ai: a.ai, value: values[a.ai] || '' }))
      .filter((p) => p.value.trim())
    return buildGs1String(parts)
  }, [values])

  const validation = useMemo(
    () => (validateInput.trim() ? validateGs1String(validateInput) : null),
    [validateInput],
  )

  function fillFromSample() {
    setValues((v) => ({
      ...v,
      '01': sampleData.gtin || v['01'],
      '10': sampleData.lot || v['10'],
      '21': sampleData.serial || v['21'],
    }))
    onStatus('GS1 fields filled from sample data')
  }

  function apply() {
    if (!built.text) {
      onStatus('Enter at least one GS1 AI value')
      return
    }
    onApplyToBarcode(built.text)
    setValidateInput(built.text)
  }

  return (
    <section>
      <h2>GS1 AI builder</h2>
      <p className="hint">
        Build (01)(10)(17)(21)… strings for GS1-128 / DataMatrix / QR.
      </p>
      <div className="stack-btns">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={fillFromSample}
        >
          Fill from sample data
        </button>
      </div>
      {GS1_AIS.filter((a) =>
        ['01', '10', '17', '21', '11', '15'].includes(a.ai),
      ).map((a) => (
        <label className="field-stack" key={a.ai}>
          ({a.ai}) {a.name}
          <input
            className="input"
            value={values[a.ai] || ''}
            placeholder={a.hint}
            onChange={(e) =>
              setValues((prev) => ({ ...prev, [a.ai]: e.target.value }))
            }
          />
        </label>
      ))}
      <label className="field-stack">
        Built string
        <textarea
          className="textarea"
          rows={2}
          readOnly
          value={built.text}
          placeholder="(01)…(17)…(10)…(21)…"
        />
      </label>
      {built.errors.length > 0 && (
        <ul className="preflight-list">
          {built.errors.map((e) => (
            <li key={e} className="preflight-warn">
              {e}
            </li>
          ))}
        </ul>
      )}
      <div className="stack-btns">
        <button type="button" className="btn btn-secondary btn-sm" onClick={apply}>
          Apply to selected barcode
        </button>
      </div>

      <label className="field-stack">
        Validate GS1 string
        <textarea
          className="textarea"
          rows={2}
          value={validateInput}
          placeholder="(01)00012345678905(17)261231(10)LOT"
          onChange={(e) => setValidateInput(e.target.value)}
        />
      </label>
      {validation && (
        <p className={validation.ok ? 'hint preflight-ok' : 'hint'}>
          {validation.ok
            ? `Valid — ${validation.parts.length} AI(s)`
            : validation.errors.join(' · ')}
        </p>
      )}
    </section>
  )
}
