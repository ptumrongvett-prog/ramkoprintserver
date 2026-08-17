/**
 * Create dbo.Operators + dbo.AppUsers on RamkoPrintDB (safe to re-run).
 *
 *   node server/serialization/provision-users.mjs
 *   npm run db:users
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sql from 'mssql'
import dotenv from 'dotenv'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

dotenv.config({ path: path.join(repoRoot, '.env') })
dotenv.config({ path: path.join(repoRoot, '../rosterApi/.env') })

const server = process.env.SQL_SERVER || process.env.DB_SERVER || '10.4.10.35'
const port = Number(process.env.SQL_PORT || process.env.DB_PORT || 1433)
const user =
  process.env.RAMKO_DB_USER ||
  process.env.SQL_USER ||
  process.env.DB_USER
const password =
  process.env.RAMKO_DB_PASSWORD ||
  process.env.SQL_PASSWORD ||
  process.env.DB_PASSWORD
const dbName = process.env.RAMKO_DB_NAME || process.env.SQL_DATABASE || 'RamkoPrintDB'

if (!user || !password) {
  console.error('Missing SQL credentials (RAMKO_DB_USER / SQL_USER + password)')
  process.exit(1)
}

const script = fs.readFileSync(path.join(__dirname, 'schema-users.sql'), 'utf8')
const batches = script
  .split(/^\s*GO\s*$/gim)
  .map((s) => s.trim())
  .filter(Boolean)

const pool = await sql.connect({
  server,
  port,
  database: dbName,
  user,
  password,
  options: {
    encrypt: false,
    trustServerCertificate: true,
    enableArithAbort: true,
  },
})

console.log(`Connected ${server}:${port} / ${dbName} as ${user}`)
for (const batch of batches) {
  await pool.request().query(batch)
}
console.log('Done — dbo.Operators + dbo.AppUsers ready.')
await pool.close()
