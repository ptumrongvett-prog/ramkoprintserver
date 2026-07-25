/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional public master relay URL baked in at build time. */
  readonly VITE_MASTER_URL?: string
  /**
   * Google OAuth 2.0 Web client ID (public) for Sheets research-audit backup.
   * Never put a client secret here — SPA uses GIS token client + JS origins.
   */
  readonly VITE_GOOGLE_CLIENT_ID?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
