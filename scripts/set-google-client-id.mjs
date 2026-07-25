/**
 * Write VITE_GOOGLE_CLIENT_ID into the gitignored .env.
 *
 *   npm run set-google-client-id -- 1234-abc.apps.googleusercontent.com
 *
 * Only the public Web client ID belongs here — never a client secret.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ENV_FILE = path.join(ROOT, '.env')
const KEY = 'VITE_GOOGLE_CLIENT_ID'

const raw = String(process.argv[2] || '').trim()

if (!raw || raw === '--help' || raw === '-h') {
  console.log(`
  Usage: npm run set-google-client-id -- <client-id>

  Get the ID at:
    https://console.cloud.google.com/auth/clients?project=a1-ramko-ai-agent
    Create OAuth client -> Web application
    Authorized JavaScript origins:
      http://localhost:1420
      http://127.0.0.1:1420

  Paste the "Client ID" (ends in .apps.googleusercontent.com).
`)
  process.exit(raw ? 0 : 1)
}

if (raw.includes('GOCSPX-')) {
  console.error(
    '\n  x That looks like a client SECRET. Only the Client ID is needed, and\n' +
      '    a secret must never be stored in a Vite env var (it ships to the browser).\n',
  )
  process.exit(1)
}

if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(raw)) {
  console.error(
    `\n  x "${raw}" does not look like a Google client ID.\n` +
      '    Expected something ending in .apps.googleusercontent.com\n',
  )
  process.exit(1)
}

const existing = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8') : ''
const line = `${KEY}=${raw}`

// Replace the key whether it is currently set, blank, or commented out.
const keyLine = new RegExp(`^\\s*#?\\s*${KEY}=.*$`, 'm')
const next = keyLine.test(existing)
  ? existing.replace(keyLine, line)
  : `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}${line}\n`

writeFileSync(ENV_FILE, next, 'utf8')

console.log(`
  ok  ${KEY} written to .env (gitignored)

  Next:
    1. Restart the dev server so Vite picks it up:  npm run dev
    2. Govern -> Activity -> Connect Google  (sign in as it@ramko.com)
`)
