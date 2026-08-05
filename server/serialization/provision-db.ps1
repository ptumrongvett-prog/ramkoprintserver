# Provision RamkoPrintDB on bebop-db.ramko.local using Windows Authentication.
# Run: powershell -ExecutionPolicy Bypass -File server/serialization/provision-db.ps1

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Data

$Server = if ($env:SQL_SERVER) { $env:SQL_SERVER } else { 'bebop-db.ramko.local' }
$DbName = if ($env:RAMKO_DB_NAME) { $env:RAMKO_DB_NAME } else { 'RamkoPrintDB' }
$AppUser = if ($env:RAMKO_DB_USER) { $env:RAMKO_DB_USER } else { 'ramko_print_app' }
$AppPassword = if ($env:RAMKO_DB_PASSWORD) { $env:RAMKO_DB_PASSWORD } else { 'RamkoPrint@Ramko2024!' }

$Root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$SchemaPath = Join-Path $PSScriptRoot 'schema.sql'

function Invoke-Sql {
  param(
    [string]$Database,
    [string]$Query,
    [int]$Timeout = 120
  )
  $cs = "Server=$Server;Database=$Database;Integrated Security=True;TrustServerCertificate=True;Encrypt=False"
  $conn = New-Object System.Data.SqlClient.SqlConnection $cs
  $conn.Open()
  try {
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $Query
    $cmd.CommandTimeout = $Timeout
    $reader = $cmd.ExecuteReader()
    $table = New-Object System.Data.DataTable
    $table.Load($reader)
    return ,$table
  } finally {
    $conn.Close()
  }
}

function Invoke-SqlNonQuery {
  param(
    [string]$Database,
    [string]$Query,
    [int]$Timeout = 120
  )
  $cs = "Server=$Server;Database=$Database;Integrated Security=True;TrustServerCertificate=True;Encrypt=False"
  $conn = New-Object System.Data.SqlClient.SqlConnection $cs
  $conn.Open()
  try {
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $Query
    $cmd.CommandTimeout = $Timeout
    return $cmd.ExecuteNonQuery()
  } finally {
    $conn.Close()
  }
}

function Invoke-SqlBatches {
  param(
    [string]$Database,
    [string]$Script
  )
  $batches = [regex]::Split($Script, '(?im)^\s*GO\s*$') | Where-Object { $_.Trim().Length -gt 0 }
  foreach ($batch in $batches) {
    Invoke-SqlNonQuery -Database $Database -Query $batch.Trim() | Out-Null
  }
}

Write-Host "Server: $Server (Windows Auth as $([System.Security.Principal.WindowsIdentity]::GetCurrent().Name))"

$who = Invoke-Sql -Database 'master' -Query @"
SELECT SYSTEM_USER AS u,
       IS_SRVROLEMEMBER('sysadmin') AS sa,
       IS_SRVROLEMEMBER('dbcreator') AS dbc
"@
$row0 = $who.Rows[0]
Write-Host ("Session: {0}  sysadmin={1} dbcreator={2}" -f $row0['u'], $row0['sa'], $row0['dbc'])

$dbs = Invoke-Sql -Database 'master' -Query "SELECT name FROM sys.databases ORDER BY name"
Write-Host '=== Databases before ==='
foreach ($r in $dbs.Rows) { Write-Host (" - {0}" -f $r['name']) }

$exists = $false
foreach ($r in $dbs.Rows) { if ($r['name'] -eq $DbName) { $exists = $true } }
if (-not $exists) {
  Write-Host "Creating database [$DbName]..."
  Invoke-SqlNonQuery -Database 'master' -Query "CREATE DATABASE [$DbName] COLLATE SQL_Latin1_General_CP1_CI_AS" | Out-Null
  Write-Host 'Created.'
} else {
  Write-Host "[$DbName] already exists"
}

$loginSql = @"
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'$($AppUser.Replace("'","''"))')
BEGIN
  CREATE LOGIN [$AppUser] WITH PASSWORD = N'$($AppPassword.Replace("'","''"))',
    CHECK_POLICY = OFF, CHECK_EXPIRATION = OFF;
END
"@
Invoke-SqlNonQuery -Database 'master' -Query $loginSql | Out-Null
Write-Host "Login [$AppUser] ensured"

$userSql = @"
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'$($AppUser.Replace("'","''"))')
  CREATE USER [$AppUser] FOR LOGIN [$AppUser];
ALTER ROLE db_owner ADD MEMBER [$AppUser];
"@
Invoke-SqlNonQuery -Database $DbName -Query $userSql | Out-Null
Write-Host "User [$AppUser] granted db_owner on $DbName"

Write-Host 'Applying schema.sql...'
$schema = Get-Content -LiteralPath $SchemaPath -Raw -Encoding UTF8
Invoke-SqlBatches -Database $DbName -Script $schema

$tables = Invoke-Sql -Database $DbName -Query "SELECT name FROM sys.tables WHERE is_ms_shipped = 0 ORDER BY name"
Write-Host "=== Tables in $DbName ==="
foreach ($r in $tables.Rows) { Write-Host (" - {0}" -f $r['name']) }

$dbsAfter = Invoke-Sql -Database 'master' -Query "SELECT name FROM sys.databases ORDER BY name"
Write-Host '=== Databases after ==='
foreach ($r in $dbsAfter.Rows) { Write-Host (" - {0}" -f $r['name']) }

# Write local .env (gitignored)
$envPath = Join-Path $Root '.env'
$block = @"

# Ramko print server (MSSQL on BEBOP-DB) — Windows Auth used to provision
SQL_SERVER=$Server
SQL_PORT=1433
SQL_DATABASE=$DbName
SQL_USER=$AppUser
SQL_PASSWORD=$AppPassword
SQL_ENCRYPT=false
SQL_TRUST_SERVER_CERTIFICATE=true
SQL_USE_UTC=false
"@
if (-not (Test-Path $envPath)) {
  Set-Content -LiteralPath $envPath -Value $block.TrimStart() -Encoding UTF8
  Write-Host "Wrote $envPath"
} elseif (-not ((Get-Content $envPath -Raw) -match "SQL_DATABASE=$DbName")) {
  Add-Content -LiteralPath $envPath -Value $block -Encoding UTF8
  Write-Host "Appended SQL settings to .env"
}

# Verify app login
try {
  $appCs = "Server=$Server;Database=$DbName;User ID=$AppUser;Password=$AppPassword;TrustServerCertificate=True;Encrypt=False"
  $appConn = New-Object System.Data.SqlClient.SqlConnection $appCs
  $appConn.Open()
  $appCmd = $appConn.CreateCommand()
  $appCmd.CommandText = "SELECT DB_NAME() AS db, SYSTEM_USER AS u, COUNT(*) AS table_count FROM sys.tables WHERE is_ms_shipped = 0"
  $r = $appCmd.ExecuteReader()
  $t = New-Object System.Data.DataTable
  $t.Load($r)
  Write-Host ("App login OK: db={0} user={1} tables={2}" -f $t.Rows[0].db, $t.Rows[0].u, $t.Rows[0].table_count)
  $appConn.Close()
} catch {
  Write-Warning "App login verify failed: $($_.Exception.Message)"
}

Write-Host ''
Write-Host 'Done.'
Write-Host "Database : $DbName"
Write-Host "App user : $AppUser"
Write-Host "Server   : $Server"
