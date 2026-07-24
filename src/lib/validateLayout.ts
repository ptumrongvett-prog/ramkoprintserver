import { applyStockSize, rotateLabelOrientation } from './applyStock'
import { documentElementsFit } from './reflowLabel'
import { LABEL_TEMPLATES } from './templates'
import { ZEBRA_STOCKS } from './zebraStocks'

/** Dev/CI check: every template fits its stock; reflow + swap fit all catalog sizes. */
export function collectLayoutValidationErrors(): string[] {
  const errors: string[] = []

  for (const tpl of LABEL_TEMPLATES) {
    let doc = tpl.build()
    if (!documentElementsFit(doc)) {
      errors.push(`Template "${tpl.id}" build(): elements outside label`)
    }

    for (const stock of ZEBRA_STOCKS) {
      const resized = applyStockSize(doc, stock.id)
      if (!documentElementsFit(resized)) {
        errors.push(
          `Template "${tpl.id}" + stock "${stock.id}": resize overflow`,
        )
      }
      const swapped = rotateLabelOrientation(resized)
      if (!documentElementsFit(swapped)) {
        errors.push(
          `Template "${tpl.id}" + stock "${stock.id}": swap W↔H overflow`,
        )
      }
    }
  }

  return errors
}
