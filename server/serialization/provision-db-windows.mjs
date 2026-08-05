/**
 * Provision RamkoPrintDB using Windows Authentication (RAMKO domain).
 * Server: bebop-db.ramko.local (or 10.4.10.35)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sql from 'mssql'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

const server = process.env.SQL_SERVER || 'bebop-db.ramko.local'
const port = Number(process.env.SQL_PORT || 1433)
const dbName = process.env.RAMKO_DB_NAME || 'RamkoPrintDB'
const appUser = process.env.RAMKO_DB_USER || 'ramko_print_app'
const appPassword = process.env.RAMKO_DB_PASSWORD || 'RamkoPrint@Ramko2024!'

const baseConfig = {
  server,
  port,
  options: {
    encrypt: false,
    trustServerCertificate: true,
    enableArithAbort: true,
    useUTC: false,
    trustedConnection: true,
  },
  // tedious / mssql Windows auth
  authentication: {
    type: 'ntlm',
    options: {
      domain: process.env.USERDOMAIN || 'RAMKO',
      userName: process.env.USERNAME || 'rtumrongvett',
      password: process.env.WINDOWS_PASSWORD || '',
    },
  },
  connectionTimeout: 30000,
  requestTimeout: 120000,
}

function splitBatches(script) {
  return script
    .split(/^\s*GO\s*$/gim)
    .map((s) => s.trim())
    .filter(Boolean)
}

async function connectMaster() {
  // Prefer true integrated auth via msnodesqlv8 if available; else try default
  // tedious trustedConnection (works when run as the Windows user).
  const attempts = [
    {
      name: 'integrated (tedious)',
      config: {
        server,
        port,
        database: 'master',
        options: {
          encrypt: false,
          trustServerCertificate: true,
          enableArithAbort: true,
          useUTC: false,
          trustedConnection: true,
        },
        connectionTimeout: 30000,
        requestTimeout: 120000,
      },
    },
  ]

  // Optional: msnodesqlv8 driver path
  try {
    await import('msnodesqlv8')
    attempts.unshift({
      name: 'msnodesqlv8',
      config: {
        server,
        database: 'master',
        driver: 'msnodesqlv8',
        options: {
          trustedConnection: true,
          trustServerCertificate: true,
          useUTC: false,
        },
        connectionTimeout: 30000,
        requestTimeout: 120000,
      },
    })
  } catch {
    /* optional */
  }

  let lastErr
  for (const attempt of attempts) {
    try {
      console.log(`Trying ${attempt.name} → ${server}…`)
      const pool = await sql.connect(attempt.config)
      console.log(`Connected as ${attempt.name}`)
      return pool
    } catch (e) {
      lastErr = e
      console.warn(`  failed: ${e.message}`)
      try {
        await sql.close()
      } catch {
        /* ignore */
      }
    }
  }
  throw lastErr
}

async function main() {
  let pool = await connectMaster()

  const who = await pool.request().query(`
    SELECT
      SYSTEM_USER AS system_user,
      SUSER_SNAME() AS suser_sname,
      ORIGINAL_LOGIN() AS original_login,
      IS_SRVROLEMEMBER('dbcreator') AS dbcreator,
      IS_SRVROLEMEMBER('sysadmin') AS sysadmin
  `)
  console.log('=== Session ===', who.recordset[0])

  const dbs = await pool.request().query(`SELECT name FROM sys.databases ORDER BY name`)
  console.log('=== Databases ===')
  for (const r of dbs.recordset) console.log(' -', r.name)

  const exists = dbs.recordset.some((r) => r.name === dbName)
  if (!exists) {
    console.log(`Creating [${dbName}]…`)
    await pool.request().query(`
      CREATE DATABASE [${dbName}] COLLATE SQL_Latin1_General_CP1_CI_AS
    `)
    console.log('Created.')
  } else {
    console.log(`[${dbName}] already exists`)
  }

  try {
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${appUser.replace(/'/g, "''")}')
      BEGIN
        CREATE LOGIN [${appUser}] WITH PASSWORD = N'${appPassword.replace(/'/g, "''")}',
          CHECK_POLICY = OFF, CHECK_EXPIRATION = OFF;
      END
    `)
    console.log(`Login [${appUser}] ensured`)
  } catch (e) {
    console.warn('Login create:', e.message)
  }

  await pool.close()
  await sql.close()

  pool = await sql.connect({
    server,
    port,
    database: dbName,
    options: {
      encrypt: false,
      trustServerCertificate: true,
      enableArithAbort: true,
      useUTC: false,
      trustedConnection: true,
    },
    connectionTimeout: 30000,
    requestTimeout: 120000,
  })

  try {
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${appUser.replace(/'/g, "''")}')
        CREATE USER [${appUser}] FOR LOGIN [${appUser}];
      ALTER ROLE db_owner ADD MEMBER [${appUser}];
    `)
    console.log(`User [${appUser}] = db_owner`)
  } catch (e) {
    console.warn('User grant:', e.message)
  }

  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')
  console.log('Applying schema…')
  for (const batch of splitBatches(schema)) {
    await pool.request().batch(batch)
  }

  const tables = await pool.request().query(`
    SELECT name FROM sys.tables WHERE is_ms_shipped = 0 ORDER BY name
  `)
  console.log('=== Tables ===')
  for (const r of tables.recordset) console.log(' -', r.name)

  await pool.close()

  const envPath = path.join(repoRoot, '.env')
  const block = `
# Ramko print server (MSSQL on BEBOP-DB)
SQL_SERVER=${server}
SQL_PORT=${port}
SQL_DATABASE=${dbName}
SQL_USER=${appUser}
SQL_PASSWORD=${appPassword}
SQL_ENCRYPT=false
SQL_TRUST_SERVER_CERTIFICATE=true
SQL_USE_UTC=false
`
  if (!fs.existsSync(envPath)) {
    fs.writeFileSync(envPath, block.trimStart())
  } else {
    const cur = fs.readFileSync(envPath, 'utf8')
    if (!cur.includes(`SQL_DATABASE=${dbName}`)) fs.appendFileSync(envPath, block)
  }
  console.log('\nDone — RamkoPrintDB ready.')
}

main().catch((e) => {
  console.error('FAILED:', e.message)
  process.exit(1)
})
