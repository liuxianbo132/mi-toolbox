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
$data = Join-Path $State 'data'
$postmasterPidFile = Join-Path $data 'postmaster.pid'

function Get-PostgresListeners {
  Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 45432
}

function Assert-StatePostgresListener($listeners) {
  if (!$listeners.Count) {
    throw "No PostgreSQL listener found on 127.0.0.1:45432 for -State '$State'."
  }
  $postmaster = @(Get-Content -LiteralPath $postmasterPidFile -TotalCount 4 -ErrorAction SilentlyContinue)
  if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1' -or
      $postmaster.Count -ne 4 -or $postmaster[0] -ne [string]$listeners[0].OwningProcess -or
      $postmaster[1].Replace('/', '\') -ne $data -or $postmaster[3] -ne '45432' -or
      (Get-Process -Id $listeners[0].OwningProcess -ErrorAction SilentlyContinue).ProcessName -ne 'postgres') {
    throw "Port 45432 is occupied by a listener that does not belong to PostgreSQL for -State '$State'. Use the State that owns 127.0.0.1:45432, or free the port before retrying."
  }
}

$pgListeners = @(Get-PostgresListeners)
if ($pgListeners.Count) {
  Assert-StatePostgresListener $pgListeners
} elseif (Test-Path -LiteralPath $postmasterPidFile) {
  & "$PostgresBin/pg_ctl.exe" status -D $data | Out-Null
  if (!$LASTEXITCODE) {
    throw "PostgreSQL for -State '$State' is running without the expected listener on 127.0.0.1:45432."
  }
}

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
$env:Path = "$PostgresBin;$env:Path"
if (!$pgListeners.Count) {
  if (!(Test-Path -LiteralPath (Join-Path $data 'PG_VERSION'))) {
    $passwordFile = Join-Path $State 'init-password.txt'
    $s.admin | Set-Content -LiteralPath $passwordFile -Encoding ascii
    & "$PostgresBin/initdb.exe" -D $data -U mi_admin "--pwfile=$passwordFile" --auth=scram-sha-256 --encoding=UTF8 --no-locale | Out-Null
    if ($LASTEXITCODE) { throw 'PostgreSQL initialization failed' }
    Remove-Item -LiteralPath $passwordFile
  }
  $pgLog = Join-Path $State 'postgres.log'
  $arguments = "-D `"$data`" -l `"$pgLog`" -o `"-h 127.0.0.1 -p 45432`" -w start"
  $process = Start-Process "$PostgresBin/pg_ctl.exe" -ArgumentList $arguments -WindowStyle Hidden -PassThru
  $null = $process.Handle
  $process.WaitForExit()
  if ($process.ExitCode -ne 0) { throw "PostgreSQL failed. See $pgLog" }
  Assert-StatePostgresListener @(Get-PostgresListeners)
}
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
