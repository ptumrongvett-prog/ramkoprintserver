import sql from 'mssql'
import dotenv from 'dotenv'

dotenv.config({
  path: 'C:/Users/rtumrongvett/Documents/Workspace/inventory/invtx-traceability/.env',
})

const pool = await sql.connect({
  server: process.env.SQL_SERVER,
  database: 'master',
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  port: 1433,
  options: { encrypt: false, trustServerCertificate: true, useUTC: false },
})
const r = await pool.request().query(`
  SELECT
    SYSTEM_USER AS login_name,
    IS_SRVROLEMEMBER('dbcreator') AS dbcreator,
    IS_SRVROLEMEMBER('sysadmin') AS sysadmin,
    IS_SRVROLEMEMBER('securityadmin') AS securityadmin
`)
console.log(r.recordset[0])
await pool.close()
