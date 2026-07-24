/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional public master relay URL baked in at build time. */
  readonly VITE_MASTER_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
