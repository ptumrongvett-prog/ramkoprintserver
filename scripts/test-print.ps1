<#
.SYNOPSIS
  Send a test label to a network Zebra printer over raw TCP :9100.

.DESCRIPTION
  Needs no admin rights, no printer driver, and no installed software -- it
  talks straight to the printer's raw socket. The label is sized from the
  printer's own reported PRINT WIDTH / LABEL LENGTH, so it cannot overflow the
  loaded stock.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/test-print.ps1
  powershell -ExecutionPolicy Bypass -File scripts/test-print.ps1 -Printer 10.6.0.30
#>
[CmdletBinding()]
param(
  [string]$Printer = '10.6.0.22',
  [int]$Port = 9100,
  [int]$TimeoutMs = 4000
)

$ErrorActionPreference = 'Stop'

function Send-Zpl {
  param([string]$Payload, [int]$ReadWaitMs = 0)

  $client = New-Object System.Net.Sockets.TcpClient
  try {
    if (-not $client.BeginConnect($Printer, $Port, $null, $null).AsyncWaitHandle.WaitOne($TimeoutMs)) {
      throw "No answer from ${Printer}:${Port} within ${TimeoutMs}ms."
    }
    $stream = $client.GetStream()
    $bytes = [Text.Encoding]::ASCII.GetBytes($Payload)
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush()

    if ($ReadWaitMs -le 0) { return '' }

    Start-Sleep -Milliseconds $ReadWaitMs
    $reply = ''
    $buffer = New-Object byte[] 4096
    while ($stream.DataAvailable) {
      $read = $stream.Read($buffer, 0, $buffer.Length)
      $reply += [Text.Encoding]::ASCII.GetString($buffer, 0, $read)
    }
    return $reply
  }
  finally { $client.Close() }
}

function Get-Config { Send-Zpl "^XA^HH^XZ`r`n" 2500 }

function Get-ConfigValue {
  param([string]$Config, [string]$Label)
  foreach ($line in $Config -split "`n") {
    if ($line -match "^\s*(.+?)\s{2,}$([regex]::Escape($Label))\s*$") { return $Matches[1].Trim() }
  }
  return $null
}

Write-Host "Probing ${Printer}:${Port} ..."
$identity = (Send-Zpl "~HI`r`n" 1500).Trim()
if (-not $identity) { throw "Connected, but the printer did not identify itself. Is it a ZPL printer?" }
Write-Host "Printer:  $identity"

$config = Get-Config
$width = [int](Get-ConfigValue $config 'PRINT WIDTH')
$length = [int](Get-ConfigValue $config 'LABEL LENGTH')
$before = Get-ConfigValue $config 'RESET CNTR1'
Write-Host "Media:    $width x $length dots"
Write-Host "Counter:  $before"

# Lay the label out proportionally so it fits whatever stock is loaded.
$left = 30
$titleY = [int]($length * 0.05)
$titleH = [Math]::Max(24, [int]($length * 0.16))
$subY = $titleY + $titleH + 10
$subH = [Math]::Max(16, [int]($length * 0.09))
$barY = $subY + $subH + 10
$barH = [Math]::Max(30, [int]($length * 0.30))
$stamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'

$zpl = @"
^XA
^PW$width
^LL$length
^CI28
^FO$left,$titleY^A0N,$titleH,$titleH^FDRAMKO TRACK^FS
^FO$left,$subY^A0N,$subH,$subH^FD$Printer  $stamp^FS
^FO$left,$barY^BY2^BCN,$barH,N,N,N^FDRAMKOTEST^FS
^XZ
"@

Send-Zpl ($zpl -replace "`r?`n", "`r`n") | Out-Null
Write-Host "Sent test label."

Start-Sleep -Seconds 5
$after = Get-ConfigValue (Get-Config) 'RESET CNTR1'
Write-Host "Counter:  $after"

if ($after -ne $before) {
  Write-Host "OK - the printer advanced its label counter, so paper physically moved." -ForegroundColor Green
}
else {
  Write-Warning "Counter did not change. The printer accepted the data but did not print. Check for a pause state, media out, or a different physical unit at this IP."
}
