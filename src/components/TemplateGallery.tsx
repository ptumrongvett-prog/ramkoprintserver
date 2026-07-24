import { LABEL_TEMPLATES, type LabelTemplate } from '../lib/templates'

type Props = {
  activeName?: string
  onPick: (tpl: LabelTemplate) => void
}

export function TemplateGallery({ activeName, onPick }: Props) {
  return (
    <section className="templates">
      <h2>Templates</h2>
      <p className="hint">Start from a stock layout, then customize on the canvas.</p>
      <div className="template-grid">
        {LABEL_TEMPLATES.map((tpl) => {
          const active = activeName === tpl.name
          return (
            <button
              key={tpl.id}
              type="button"
              className={`template-card${active ? ' is-active' : ''}`}
              onClick={() => onPick(tpl)}
            >
              <span className="template-card-name">{tpl.name}</span>
              <span className="template-card-blurb">{tpl.blurb}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
