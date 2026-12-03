param(
  [Parameter(Mandatory)][string] $PostgresBin,
  [Parameter(Mandatory)][string] $PostgrestExe
)
$ErrorActionPreference = 'Stop'
$launcher = Join-Path $PSScriptRoot 'start-local-backend.ps1'
$root = Join-Path $env:TEMP ('mi-toolbox-init-test-' + [Guid]::NewGuid())
$successState = Join-Path $root 'fresh'
$retryState = Join-Path $root 'retry'
$stopBeforeStart = 'Test stopped before starting services'
$originalPath = $env:Path

# Run real initdb without touching any listener or starting a service.
function Get-NetTCPConnection { return }
function Start-Process { throw $stopBeforeStart }

function Invoke-Launcher([string] $state, [string] $expected) {
  try {
    & $launcher -PostgresBin $PostgresBin -PostgrestExe $PostgrestExe -State $state
  } catch {
    if ($_.Exception.Message -eq $expected) { return }
    throw
  }
  throw 'Launcher did not stop at the expected stage'
}

function Assert-InitializedState([string] $state) {
  if (!(Test-Path -LiteralPath (Join-Path $state 'data/PG_VERSION')) -or
      !(Test-Path -LiteralPath (Join-Path $state 'local-settings.json')) -or
      (Test-Path -LiteralPath (Join-Path $state 'init-password.txt'))) {
    throw 'Expected an initialized cluster and runtime settings without a bootstrap password file'
  }
}

try {
  Invoke-Launcher $successState $stopBeforeStart
  Assert-InitializedState $successState
  Write-Output 'PASS: fresh init removes the bootstrap file before service startup'

  $retryData = Join-Path $retryState 'data'
  $null = New-Item -ItemType Directory -Path $retryData
  $blocker = Join-Path $retryData 'block-initdb'
  $null = New-Item -ItemType File -Path $blocker
  Invoke-Launcher $retryState 'PostgreSQL initialization failed'
  $settingsFile = Join-Path $retryState 'local-settings.json'
  $passwordFile = Join-Path $retryState 'init-password.txt'
  if ((Test-Path -LiteralPath (Join-Path $retryData 'PG_VERSION')) -or
      !(Test-Path -LiteralPath $passwordFile) -or
      (Get-Content -LiteralPath $passwordFile) -cne (Get-Content -LiteralPath $settingsFile -Raw | ConvertFrom-Json).admin) {
    throw 'Failed init should leave the bootstrap file and runtime settings available for retry'
  }
  $settingsHash = (Get-FileHash -LiteralPath $settingsFile).Hash
  Write-Output 'PASS: failed init retains the bootstrap file and runtime settings'

  Move-Item -LiteralPath $blocker -Destination (Join-Path $retryState 'block-initdb')
  Invoke-Launcher $retryState $stopBeforeStart
  Assert-InitializedState $retryState
  Invoke-Launcher $retryState $stopBeforeStart
  Assert-InitializedState $retryState
  if ((Get-FileHash -LiteralPath $settingsFile).Hash -cne $settingsHash) {
    throw 'Runtime settings changed across retry or rerun'
  }
  Write-Output 'PASS: successful retry removes the bootstrap file and rerun preserves runtime settings'
} finally {
  $env:Path = $originalPath
  Write-Output "Disposable State root: $root"
}
