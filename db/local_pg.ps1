# Project-local PostgreSQL cluster for Windows (no Docker, no admin rights, separate from any installed service).
# Uses the programs of an installed PostgreSQL (any version from 14). Data lives in %LOCALAPPDATA%\ovitrap-pg,
# outside OneDrive, so sync cannot corrupt it.
#   .\db\local_pg.ps1 init     create the cluster, the role and the database (once)
#   .\db\local_pg.ps1 start    start it on 127.0.0.1:5433
#   .\db\local_pg.ps1 stop
#   .\db\local_pg.ps1 status
# Connection: postgres://ovitrap:ovitrap_dev@127.0.0.1:5433/ovitrap (the backend's default)
# Set PG_BIN to the PostgreSQL bin folder if it is not found automatically.
param([Parameter(Mandatory = $true)][ValidateSet('init', 'start', 'stop', 'status')][string]$Action)

$bin = $env:PG_BIN
if (-not $bin) {
  $found = Get-ChildItem 'C:\Program Files\PostgreSQL' -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path (Join-Path $_.FullName 'bin\pg_ctl.exe') } |
    Sort-Object { [int]($_.Name -replace '\D', '') } -Descending | Select-Object -First 1
  if ($found) { $bin = Join-Path $found.FullName 'bin' }
}
if (-not $bin -or -not (Test-Path (Join-Path $bin 'pg_ctl.exe'))) {
  Write-Error 'PostgreSQL not found. Install it from https://www.postgresql.org/download/windows/ or set PG_BIN to its bin folder.'
  exit 1
}

$root = Join-Path $env:LOCALAPPDATA 'ovitrap-pg'
$data = Join-Path $root 'data'
$log = Join-Path $root 'server.log'
$port = 5433
$pw = 'ovitrap_dev'   # local development password only

function Start-Cluster {
  # Detached, because pg_ctl keeps the console open on Windows
  Start-Process -FilePath (Join-Path $bin 'pg_ctl.exe') -WindowStyle Hidden -ArgumentList @(
    '-D', "`"$data`"", '-l', "`"$log`"", '-o', "`"-p $port -c listen_addresses=127.0.0.1`"", 'start')
  for ($i = 0; $i -lt 20 -and -not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep 1 }
  if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { Write-Host "Listening on 127.0.0.1:$port" }
  else { Write-Error "Did not start. See $log" }
}

switch ($Action) {
  'init' {
    if (Test-Path (Join-Path $data 'PG_VERSION')) { Write-Host "Cluster already exists at $data"; break }
    New-Item -ItemType Directory -Force $root | Out-Null
    $pwfile = Join-Path $env:TEMP 'ovitrap_pw.txt'
    Set-Content $pwfile $pw -NoNewline
    & (Join-Path $bin 'initdb.exe') -D $data -U ovitrap --auth=scram-sha-256 --pwfile=$pwfile -E UTF8 --locale=C | Out-Null
    Remove-Item $pwfile
    Start-Cluster
    $env:PGPASSWORD = $pw
    & (Join-Path $bin 'createdb.exe') -h 127.0.0.1 -p $port -U ovitrap ovitrap
    Write-Host "Ready: postgres://ovitrap:$pw@127.0.0.1:$port/ovitrap"
  }
  'start'  { Start-Cluster }
  'stop'   { & (Join-Path $bin 'pg_ctl.exe') -D $data -m fast stop }
  'status' { & (Join-Path $bin 'pg_ctl.exe') -D $data status }
}
