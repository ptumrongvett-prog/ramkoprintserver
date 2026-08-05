/**
 * Provision RamkoPrintDB on BEBOP-DB (10.4.10.35).
 *
 * Usage (from repo root, with admin-capable SQL login):
 *   node server/serialization/provision-db.mjs
 *
 * Env (or defaults from roster-style LAN):
 *   SQL_SERVER, SQL_PORT, SQL_USER, SQL_PASSWORD
 *   RAMKO_DB_NAME (default RamkoPrintDB)
 *   RAMKO_DB_USER / RAMKO_DB_PASSWORD (app login to create)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sql from 'mssql'
import dotenv from 'dotenv'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

// Prefer Ramko-Track .env, then rosterApi .env for bootstrap credentials
dotenv.config({ path: path.join(repoRoot, '.env') })
dotenv.config({ path: path.join(repoRoot, '../rosterApi/.env') })

const server = process.env.SQL_SERVER || process.env.DB_SERVER || '10.4.10.35'
const port = Number(process.env.SQL_PORT || process.env.DB_PORT || 1433)
const user = process.env.SQL_USER || process.env.DB_USER
const password = process.env.SQL_PASSWORD || process.env.DB_PASSWORD
const dbName = process.env.RAMKO_DB_NAME || 'RamkoPrintDB'
const appUser = process.env.RAMKO_DB_USER || 'ramko_print_app'
const appPassword = process.env.RAMKO_DB_PASSWORD || 'RamkoPrint@Ramko2024!'

if (!user || !password) {
  console.error('Missing SQL_USER/SQL_PASSWORD (or DB_USER/DB_PASSWORD)')
  process.exit(1)
}

const baseConfig = {
  server,
  port,
  user,
  password,
  options: {
    encrypt: false,
    trustServerCertificate: true,
    enableArithAbort: true,
    useUTC: false,
  },
  connectionTimeout: 20000,
  requestTimeout: 120000,
}

function splitBatches(script) {
  return script
    .split(/^\s*GO\s*$/gim)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

async function main() {
  console.log(`Connecting ${server}:${port} as ${user}…`)
  let pool = await sql.connect({ ...baseConfig, database: 'master' })

  const dbs = await pool.request().query(`
    SELECT name FROM sys.databases ORDER BY name
  `)
  console.log('=== Databases on server ===')
  for (const r of dbs.recordset) console.log(' -', r.name)

  const roles = await pool.request().query(`
    SELECT
      IS_SRVROLEMEMBER('dbcreator') AS dbcreator,
      IS_SRVROLEMEMBER('sysadmin') AS sysadmin,
      IS_SRVROLEMEMBER('securityadmin') AS securityadmin
  `)
  console.log('=== Login roles ===', roles.recordset[0])

  const exists = dbs.recordset.some((r) => r.name === dbName)
  if (!exists) {
    console.log(`Creating database [${dbName}]…`)
    await pool.request().query(`
      CREATE DATABASE [${dbName}]
      COLLATE SQL_Latin1_General_CP1_CI_AS
    `)
    console.log('Database created.')
  } else {
    console.log(`Database [${dbName}] already exists — skipping CREATE.`)
  }

  // Create login + user if we have rights
  try {
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${appUser.replace(/'/g, "''")}')
      BEGIN
        CREATE LOGIN [${appUser}] WITH PASSWORD = N'${appPassword.replace(/'/g, "''")}',
          CHECK_POLICY = OFF, CHECK_EXPIRATION = OFF;
      END
    `)
    console.log(`Login [${appUser}] ensured.`)
  } catch (e) {
    console.warn('Could not create login (need securityadmin/sysadmin):', e.message)
  }

  await pool.close()

  pool = await sql.connect({ ...baseConfig, database: dbName })
  try {
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${appUser.replace(/'/g, "''")}')
      BEGIN
        CREATE USER [${appUser}] FOR LOGIN [${appUser}];
      END
      ALTER ROLE db_owner ADD MEMBER [${appUser}];
    `)
    console.log(`User [${appUser}] granted db_owner on ${dbName}.`)
  } catch (e) {
    console.warn('Could not create DB user / grant:', e.message)
  }

  const schemaPath = path.join(__dirname, 'schema.sql')
  const schema = fs.readFileSync(schemaPath, 'utf8')
  console.log('Applying serialization schema…')
  for (const batch of splitBatches(schema)) {
    await pool.request().batch(batch)
  }
  console.log('Schema applied.')

  const tables = await pool.request().query(`
    SELECT t.name
    FROM sys.tables t
    WHERE t.is_ms_shipped = 0
    ORDER BY t.name
  `)
  console.log('=== Tables in', dbName, '===')
  for (const r of tables.recordset) console.log(' -', r.name)

  await pool.close()

  const envPath = path.join(repoRoot, '.env')
  const envExample = path.join(repoRoot, '.env.example')
  const envBlock = [
    '',
    '# Ramko print server (MSSQL on BEBOP-DB)',
    `SQL_SERVER=${server}`,
    `SQL_PORT=${port}`,
    `SQL_DATABASE=${dbName}`,
    `SQL_USER=${appUser}`,
    `SQL_PASSWORD=${appPassword}`,
    'SQL_ENCRYPT=false',
    'SQL_TRUST_SERVER_CERTIFICATE=true',
    'SQL_USE_UTC=false',
    '',
  ].join('\n')

  // Update .env.example without secrets pattern if present
  let example = ''
  if (fs.existsSync(envExample)) {
    example = fs.readFileSync(envExample, 'utf8')
  }
  if (!example.includes('SQL_DATABASE=')) {
    fs.appendFileSync(
      envExample,
      [
        '',
        '# Ramko print server (MSSQL) — copy to .env and set password',
        'SQL_SERVER=10.4.10.35',
        'SQL_PORT=1433',
        'SQL_DATABASE=RamkoPrintDB',
        'SQL_USER=ramko_print_app',
        'SQL_PASSWORD=',
        'SQL_ENCRYPT=false',
        'SQL_TRUST_SERVER_CERTIFICATE=true',
        'SQL_USE_UTC=false',
        '',
      ].join('\n'),
    )
    console.log('Updated .env.example')
  }

  if (fs.existsSync(envPath)) {
    let cur = fs.readFileSync(envPath, 'utf8')
    if (!cur.includes('SQL_DATABASE=RamkoPrintDB') && !cur.includes(`SQL_DATABASE=${dbName}`)) {
      fs.appendFileSync(envPath, envBlock)
      console.log('Appended SQL settings to .env')
    }
  } else {
    fs.writeFileSync(envPath, envBlock.trimStart())
    console.log('Wrote .env with SQL settings')
  }

  console.log('\nDone.')
  console.log(`Server:   ${server}`)
  console.log(`Database: ${dbName}`)
  console.log(`App user: ${appUser}`)
}

main().catch((e) => {
  console.error('FAILED:', e.message)
  process.exit(1)
})
