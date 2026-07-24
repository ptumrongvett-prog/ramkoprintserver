import type { LabelDocument } from '../../types/label'
import {
  libraryIdFromImportPath,
  type TemplateFolder,
  upsertLibraryTemplate,
} from '../templateLibrary'

export type ImportAsTemplatesItem = {
  path: string
  name: string
  format: string
}

export type ImportAsTemplatesResult = {
  saved: number
  updated: number
  failed: { path: string; error: string }[]
  total: number
}

export type ImportAsTemplatesOptions = {
  author: string
  /** Zip / pack file name for the check-in note. */
  packName?: string
  /** Named local folder receiving the imported label templates. */
  folder?: Pick<TemplateFolder, 'id' | 'name'>
  /** Optional progress callback (0-based index, total). */
  onProgress?: (done: number, total: number, path: string) => void
}

/**
 * Convert every label in a prepared zip (or pick list) into a durable Ramko
 * library template. Ids are derived from the archive path so re-import upserts.
 * When a central relay is configured, each upsert is mirrored there.
 */
export async function importAllAsLibraryTemplates(
  items: ImportAsTemplatesItem[],
  load: (path: string) => Promise<{ doc: LabelDocument }>,
  opts: ImportAsTemplatesOptions,
): Promise<ImportAsTemplatesResult> {
  let saved = 0
  let updated = 0
  const failed: { path: string; error: string }[] = []
  const noteBase = opts.packName
    ? `Imported from ${opts.packName}`
    : 'Imported as Ramko template'

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    opts.onProgress?.(i, items.length, item.path)
    try {
      const { doc } = await load(item.path)
      const id = libraryIdFromImportPath(
        opts.folder ? `${opts.folder.id}/${item.path}` : item.path,
      )
      const { updated: wasUpdate } = upsertLibraryTemplate(
        id,
        doc,
        opts.author,
        `${noteBase} · ${item.path}`,
        opts.folder,
      )
      if (wasUpdate) updated++
      else saved++
    } catch (err) {
      failed.push({
        path: item.path,
        error: err instanceof Error ? err.message : 'Import failed',
      })
    }
  }

  opts.onProgress?.(items.length, items.length, '')
  return { saved, updated, failed, total: items.length }
}
