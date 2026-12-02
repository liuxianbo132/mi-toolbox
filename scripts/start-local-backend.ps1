param(
  [Parameter(Mandatory)][string] $PostgresBin,
  [Parameter(Mandatory)][string] $PostgrestExe,
  [string] $State = (Join-Path $env:LOCALAPPDATA 'mi-toolbox-local-backend')
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$PostgresBin = (Resolve-Path -LiteralPath $PostgresBin).Path
$PostgrestExe = (Resolve-Path -LiteralPath $PostgrestExe).Path
$State = [IO.Path]::GetFullPath($State)
$null = New-Item -ItemType Directory -Path $State -Force
$config = Join-Path $State 'local-settings.json'
if (!(Test-Path -LiteralPath $config)) {
  $values = @{}
  $random = [Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    foreach ($key in 'admin','rest','job','jwt') {
      $bytes = New-Object byte[] 32
      $random.GetBytes($bytes)
      $values[$key] = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    }
  } finally {
    $random.Dispose()
  }
  $values | ConvertTo-Json | Set-Content -LiteralPath $config
}
$s = Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
$data = Join-Path $State 'data'
$env:Path = "$PostgresBin;$env:Path"
# pg_ctl status only knows about the data directory of this -State. A server
# started from another State still occupies port 45432, so a bare status check
# would misread the stack as stopped and attempt a duplicate start. The
# listening port is the authority, matching how PostgREST and the API below
# decide whether to start.
$pgPortInUse = [bool](Get-NetTCPConnection -LocalPort 45432 -State Listen -ErrorAction SilentlyContinue)
& "$PostgresBin/pg_ctl.exe" status -D $data | Out-Null
$pgOwned = !$LASTEXITCODE
if (!$pgOwned -and !$pgPortInUse) {
  if (!(Test-Path -LiteralPath (Join-Path $data 'PG_VERSION'))) {
    $passwordFile = Join-Path $State 'init-password.txt'
    $s.admin | Set-Content -LiteralPath $passwordFile -Encoding ascii
    & "$PostgresBin/initdb.exe" -D $data -U mi_admin "--pwfile=$passwordFile" --auth=scram-sha-256 --encoding=UTF8 --no-locale | Out-Null
    if ($LASTEXITCODE) { throw 'PostgreSQL initialization failed' }
  }
  $pgLog = Join-Path $State 'postgres.log'
  $arguments = "-D `"$data`" -l `"$pgLog`" -o `"-h 127.0.0.1 -p 45432`" -w start"
  $process = Start-Process "$PostgresBin/pg_ctl.exe" -ArgumentList $arguments -WindowStyle Hidden -PassThru
  $process.WaitForExit()
  if ($process.ExitCode) { throw "PostgreSQL failed. See $pgLog" }
  $pgOwned = $true
}
if ($pgOwned) {
  $env:MI_ADMIN_URL = "postgres://mi_admin:$($s.admin)@127.0.0.1:45432/postgres"
  $env:MI_REST_PASSWORD = $s.rest
  $env:MI_JOBS_PASSWORD = $s.job
  $env:MI_SQL_DIR = Join-Path $repo 'sql'
  $server = Join-Path $repo 'server'
  & node (Join-Path $server 'dist/init.js')
  if ($LASTEXITCODE) { throw 'Local migration initialization failed' }
  $env:MI_ADMIN_URL = $null
  $env:MI_REST_PASSWORD = $null
  $env:MI_JOBS_PASSWORD = $null
} else {
  Write-Host 'Port 45432 is already served by a PostgreSQL started from another -State; skipping start and initialization for this State.'
}
$env:PGRST_DB_URI = "postgres://mi_local_rest:$($s.rest)@127.0.0.1:45432/postgres"
$env:PGRST_DB_SCHEMAS = 'public'
$env:PGRST_DB_ANON_ROLE = 'anon'
$env:PGRST_JWT_SECRET = $s.jwt
$env:PGRST_JWT_AUD = 'mi-toolbox-local'
$env:PGRST_SERVER_HOST = '127.0.0.1'
$env:PGRST_SERVER_PORT = '45433'
$env:PGRST_ADMIN_SERVER_PORT = '45434'
if (!(Get-NetTCPConnection -LocalPort 45433 -State Listen -ErrorAction SilentlyContinue)) {
  Start-Process $PostgrestExe -WindowStyle Hidden -RedirectStandardError (Join-Path $State 'postgrest.log') | Out-Null
}
$env:PGRST_DB_URI = $null
$env:MI_POSTGREST_URL = 'http://127.0.0.1:45433'
$env:MI_POSTGREST_READY = 'http://127.0.0.1:45434/ready'
$env:MI_JWT_SECRET = $s.jwt
$env:MI_JOB_URL = "postgres://mi_local_job:$($s.job)@127.0.0.1:45432/postgres"
$env:NODE_ENV = 'development'
$env:MI_ENABLE_DEV_LOGIN = '1'
$env:MI_API_HOST = '127.0.0.1'
$env:MI_API_PORT = '3000'
if (!(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)) {
  Start-Process (Get-Command node).Source -ArgumentList 'dist/index.js' -WorkingDirectory $server -WindowStyle Hidden -RedirectStandardOutput (Join-Path $State 'api.log') -RedirectStandardError (Join-Path $State 'api-error.log') | Out-Null
}
curl.exe -fsS --retry 6 --retry-connrefused --retry-delay 1 http://127.0.0.1:3000/health
if ($LASTEXITCODE) { throw "Local API failed health check. See $State" }
