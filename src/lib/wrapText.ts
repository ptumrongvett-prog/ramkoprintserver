/**
 * Word-wrap for canvas/ZPL text — matches Konva Text wrap="word".
 * Hard line breaks (`\n`) are preserved; long lines break on spaces.
 * Words wider than the box are split mid-word so nothing runs off the label.
 */

export function wrapCanvasText(
  measure: (line: string) => number,
  text: string,
  maxWidth: number,
): string[] {
  const limit = Math.max(1, maxWidth)
  const hardLines = String(text).split(/\r?\n/)
  const out: string[] = []

  for (const hard of hardLines) {
    if (!hard) {
      out.push('')
      continue
    }
    const words = hard.split(/\s+/).filter(Boolean)
    if (!words.length) {
      out.push('')
      continue
    }
    let line = ''
    for (const word of words) {
      const pieces = splitOversizedWord(measure, word, limit)
      for (const piece of pieces) {
        if (!line) {
          line = piece
          continue
        }
        const next = `${line} ${piece}`
        if (measure(next) <= limit) {
          line = next
        } else {
          out.push(line)
          line = piece
        }
      }
    }
    if (line) out.push(line)
  }

  return out.length ? out : ['']
}

/** Break a single token that is wider than the wrap box. */
function splitOversizedWord(
  measure: (line: string) => number,
  word: string,
  limit: number,
): string[] {
  if (measure(word) <= limit) return [word]
  const parts: string[] = []
  let chunk = ''
  for (const ch of word) {
    const next = chunk + ch
    if (chunk && measure(next) > limit) {
      parts.push(chunk)
      chunk = ch
    } else {
      chunk = next
    }
  }
  if (chunk) parts.push(chunk)
  return parts.length ? parts : [word]
}
