import { prepareImport } from './import'
import { importAllAsLibraryTemplates } from './import/asTemplates'
import {
  isImportedLibraryEntry,
  loadLibrary,
} from './templateLibrary'

/** Bump when the bundled shop pack changes so stations re-seed. */
export const DEFAULT_PACK_SEED_VERSION = 'bartender1-v1'
export const DEFAULT_PACK_URL = '/packs/Bartender1.zip'
export const DEFAULT_PACK_NAME = 'Bartender1.zip'

const SEED_KEY = 'ramko-track-default-pack-seed-v1'

export type DefaultPackSeedResult =
  | { status: 'skipped'; reason: 'already-seeded' | 'has-imports' }
  | { status: 'seeded'; saved: number; updated: number; folderNames: string[] }
  | { status: 'failed'; error: string }

/**
 * Ensure the bundled BarTender shop pack is in the local library so size
 * folders (1x0.5, 2x1, 4x2…) appear on first launch without a manual import.
 */
export async function ensureDefaultLabelPack(
  author: string,
): Promise<DefaultPackSeedResult> {
  const seededVersion = (() => {
    try {
      return localStorage.getItem(SEED_KEY)
    } catch {
      return null
    }
  })()
  const hasImports = loadLibrary().some(isImportedLibraryEntry)

  // Already applied this pack version and imports are present.
  if (seededVersion === DEFAULT_PACK_SEED_VERSION && hasImports) {
    return { status: 'skipped', reason: 'already-seeded' }
  }

  try {
    const res = await fetch(DEFAULT_PACK_URL)
    if (!res.ok) {
      return {
        status: 'failed',
        error: `Could not load default pack (${res.status})`,
      }
    }
    const buf = await res.arrayBuffer()
    const file = new File([buf], DEFAULT_PACK_NAME, {
      type: 'application/zip',
    })
    const prepared = await prepareImport(file)
    if (prepared.kind === 'single') {
      return {
        status: 'failed',
        error: 'Default pack did not contain multiple labels',
      }
    }
    const result = await importAllAsLibraryTemplates(
      prepared.items,
      prepared.load,
      {
        author,
        packName: prepared.zipName,
        foldersFromZipPaths: true,
      },
    )
    try {
      localStorage.setItem(SEED_KEY, DEFAULT_PACK_SEED_VERSION)
    } catch {
      /* ignore quota */
    }
    return {
      status: 'seeded',
      saved: result.saved,
      updated: result.updated,
      folderNames: result.folderNames,
    }
  } catch (err) {
    return {
      status: 'failed',
      error: err instanceof Error ? err.message : 'Default pack seed failed',
    }
  }
}
