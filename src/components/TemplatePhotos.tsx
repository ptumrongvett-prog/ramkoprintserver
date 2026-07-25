import type { TemplatePhoto } from '../types/label'

type Props = {
  photos: TemplatePhoto[]
  onPlace: (photo: TemplatePhoto) => void
  onRemove: (id: string) => void
}

/**
 * Photos saved with the open template (via Cut photo / Copy photo).
 * Click a thumbnail to place it back on the label.
 */
export function TemplatePhotos({ photos, onPlace, onRemove }: Props) {
  if (!photos.length) return null

  return (
    <section className="template-photos">
      <h2>Template photos</h2>
      <p className="hint">
        Saved when you Cut/Copy a square (or whole photo) — click to place again.
      </p>
      <div className="photo-grid">
        {photos.map((p) => (
          <div key={p.id} className="photo-cell">
            <button
              type="button"
              className="photo-thumb"
              title={`Place “${p.name || 'photo'}” on the label`}
              onClick={() => onPlace(p)}
            >
              <img src={p.src} alt={p.name || 'Template photo'} />
            </button>
            <button
              type="button"
              className="photo-remove"
              aria-label="Remove photo from template"
              title="Remove from Template photos"
              onClick={() => onRemove(p.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
