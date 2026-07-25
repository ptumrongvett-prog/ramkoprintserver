import { prepareImport } from './import'
import { importAllAsLibraryTemplates } from './import/asTemplates'
import {
  isImportedLibraryEntry,
  loadLibrary,
  loadTemplateFolders,
} from './templateLibrary'

/** Bump when the bundled shop pack or seed rules change so stations re-seed. */
export const DEFAULT_PACK_SEED_VERSION = 'bartender1-v2'
export const DEFAULT_PACK_URL = '/packs/Bartender1.zip'
export const DEFAULT_PACK_NAME = 'Bartender1.zip'

/** Size folders that must exist for the default pack to count as loaded. */
export const EXPECTED_SIZE_FOLDERS = [
  '1x0.5',
  '1x1',
  '2x1',
  '3x1',
  '4x2',
  '4x3',
  '4x6',
] as const

const SEED_KEY = 'ramko-track-default-pack-seed-v1'

export type DefaultPackSeedResult =
  | { status: 'skipped'; reason: 'already-seeded' }
  | { status: 'seeded'; saved: number; updated: number; folderNames: string[] }
  | { status: 'failed'; error: string }

function defaultPackLooksComplete(): boolean {
  const names = new Set(loadTemplateFolders().map((folder) => folder.name))
  if (!EXPECTED_SIZE_FOLDERS.every((name) => names.has(name))) return false
  const imported = loadLibrary().filter(isImportedLibraryEntry)
  return imported.length >= 20
}

/**
 * Fetch the bundled zip and import it into the library. Re-importing updates
 * matching templates in place, so this is safe to run repeatedly.
 */
async function seedFromBundledZip(
  author: string,
  bypassHttpCache: boolean,
): Promise<DefaultPackSeedResult> {
  try {
    const res = await fetch(
      bypassHttpCache
        ? `${DEFAULT_PACK_URL}?reload=${Date.now()}`
        : DEFAULT_PACK_URL,
      bypassHttpCache ? { cache: 'reload' } : undefined,
    )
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

/**
 * Ensure the bundled BarTender shop pack is in the local library so size
 * folders (1x0.5, 2x1, 4x2…) appear on launch without a manual import.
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

  if (
    seededVersion === DEFAULT_PACK_SEED_VERSION &&
    defaultPackLooksComplete()
  ) {
    return { status: 'skipped', reason: 'already-seeded' }
  }

  return seedFromBundledZip(author, false)
}

/**
 * Force the bundled shop pack back into the library, ignoring the seed flag and
 * the browser cache. Use when templates or size folders were deleted by hand.
 */
export async function reloadDefaultLabelPack(
  author: string,
): Promise<DefaultPackSeedResult> {
  return seedFromBundledZip(author, true)
}
