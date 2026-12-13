param(
  [ValidateSet('Deploy','Stop','Resume')]
  [string] $Action = 'Deploy'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$project = 'mi-staging-local'
$context = 'desktop-linux'
if ((docker context show) -ne $context) { throw "Expected Docker context $context." }
$compose = @('compose', '--project-name', $project, '--env-file',
  (Join-Path $PSScriptRoot 'staging-local.config.example'), '-f', (Join-Path $root 'compose.staging-local.yaml'))

function Invoke-Docker {
  & docker --context $context @args
  if ($LASTEXITCODE) { throw "Staging-local Docker command failed ($LASTEXITCODE)." }
}

$ids = @(Invoke-Docker container ls -aq --filter "label=com.docker.compose.project=$project")
$volumes = @(Invoke-Docker volume ls --format '{{.Name}}')
$networks = @(Invoke-Docker network ls --format '{{.Name}}')
$volume = $project + '_pgdata'
$network = $project + '_default'

if ($Action -eq 'Deploy') {
  if ($ids.Count -or $volume -in $volumes -or $network -in $networks) {
    throw 'Project resources already exist. Use Resume for a retained deployment.'
  }
  if (Get-NetTCPConnection -LocalPort 45500 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 45500 is already in use.'
  }
}
else {
  if (!$ids.Count -or $volume -notin $volumes -or $network -notin $networks) {
    throw 'Missing retained staging-local project resources.'
  }
  $volumeOwner = (Invoke-Docker volume inspect $volume --format '{{json .Labels}}' | ConvertFrom-Json).'com.docker.compose.project'
  $networkOwner = (Invoke-Docker network inspect $network --format '{{json .Labels}}' | ConvertFrom-Json).'com.docker.compose.project'
  if ($volumeOwner -ne $project -or $networkOwner -ne $project) { throw 'Unexpected staging-local resource owner.' }
}

# Compose requires interpolation even for Stop/Resume. Those actions do not recreate containers.
$names = 'MI_STAGE_DB_PASSWORD','MI_STAGE_REST_PASSWORD','MI_STAGE_JOBS_PASSWORD','MI_STAGE_IDENTITY_PASSWORD','MI_STAGE_JWT_SECRET'
$previous = @{}
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try {
  foreach ($name in $names) {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    $bytes = New-Object byte[] 32
    $rng.GetBytes($bytes)
    [Environment]::SetEnvironmentVariable($name, [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant(), 'Process')
  }
  if ($Action -eq 'Deploy') {
    Invoke-Docker @compose build --pull=false init
    Invoke-Docker @compose up --no-build --pull never -d --wait --wait-timeout 90
  }
  elseif ($Action -eq 'Stop') { Invoke-Docker @compose stop }
  else { Invoke-Docker @compose start --wait --wait-timeout 90 }
}
finally {
  $rng.Dispose()
  foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
}
