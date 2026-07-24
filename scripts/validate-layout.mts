import { collectLayoutValidationErrors } from '../src/lib/validateLayout.ts'

const errors = collectLayoutValidationErrors()
if (errors.length) {
  console.error('Layout validation failed:\n')
  for (const e of errors) console.error('  •', e)
  process.exit(1)
}
console.log('Layout OK: all templates × all stocks (resize + swap W↔H)')
