[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$state = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'mi-toolbox-local-backend-20261202'))
$oldState = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'mi-toolbox-local-backend'))
$data = Join-Path $state 'data'
$oldData = Join-Path $oldState 'data'
$pgCtl = Join-Path $env:TEMP 'mi-backend-runtime/package/native/bin/pg_ctl.exe'
$evidenceRoot = Join-Path $env:TEMP 'mi-backend-audit-da56f501'
$evidence = Join-Path $evidenceRoot ('verify-persistence-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + $PID)
$utf8 = [Text.UTF8Encoding]::new($false)
$null = New-Item -ItemType Directory -Path $evidence
Write-Output "EVIDENCE=$evidence"

function Invoke-LoggedCommand($name, $program, [string[]] $arguments, [int] $expectedExit = 0) {
  $ErrorActionPreference = 'Continue'
  $lines = @(& $program @arguments 2>&1)
  $code = $LASTEXITCODE
  @("$program $($arguments -join ' ')", "EXIT=$code", $lines) |
    Set-Content -Encoding UTF8 -LiteralPath (Join-Path $evidence "$name.log")
  if ($code -ne $expectedExit) { throw "$name failed (exit $code). See $evidence/$name.log" }
  $lines
}

function Get-LocalListeners {
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort 3000,45432,45433,45434)
  if ($listeners.Count -ne 4 -or @($listeners | Where-Object LocalAddress -ne '127.0.0.1').Count) {
    throw 'Expected four loopback-only listeners on ports 3000 and 45432-45434'
  }
  $listeners
}

function Assert-Target($status, $listeners) {
  $options = Get-Content -Raw -LiteralPath (Join-Path $data 'postmaster.opts')
  $expected = '"-D" "' + $data.Replace('\', '/') + '" "-h" "127.0.0.1" "-p" "45432"'
  if (!$options.Contains($expected) -or ($status -join ' ') -notmatch 'PID: (\d+)') {
    throw 'PostgreSQL data directory, address, port or PID could not be verified'
  }
  $serverPid = [int]$Matches[1]
  if (($listeners | Where-Object LocalPort -eq 45432).OwningProcess -ne $serverPid) {
    throw 'PostgreSQL PID does not own the expected listener'
  }
  $serverPid
}

function Get-OldWitness($stage) {
  $null = Invoke-LoggedCommand "old-$stage-status" $pgCtl @('status', '-D', $oldData) 3
  $files = @((Join-Path $oldData 'PG_VERSION'), (Join-Path $oldData 'postmaster.opts'),
    (Join-Path $oldState 'postgres.log'))
  $hashes = Get-FileHash -LiteralPath $files | ForEach-Object { "$($_.Hash)  $($_.Path)" }
  $hashes | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $evidence "old-$stage-hashes.log")
  $hashes -join [Environment]::NewLine
}

function Test-Health($name, $url, $expectedBody) {
  $response = Invoke-LoggedCommand $name 'curl.exe' @(
    '-fsS', '-i', '--retry', '10', '--retry-delay', '1', '--retry-connrefused', '--max-time', '4', $url)
  if (($response -join "`n") -notmatch '(?m)^HTTP/\S+ 200\b' -or
      ($expectedBody -and $response[-1] -cne $expectedBody)) {
    throw "$name did not return the expected response. See $evidence/$name.log"
  }
}

$probe = @'
const assert = require('node:assert/strict');

async function request(path, init) {
  const response = await fetch('http://127.0.0.1:3000' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    ...init,
  });
  assert.equal(response.status, 200, path);
  return response.json();
}

async function main() {
  const snapshots = [];
  for (const account of ['a', 'b']) {
    const session = await request('/auth/development', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ account }),
    });
    assert.equal(session.user.id, 'mi-local-' + account);
    assert.ok(session.accessToken);
    const auth = { headers: { authorization: 'Bearer ' + session.accessToken } };
    const items = await request('/data/items?id=eq.1&select=id,name,household_id,is_deleted', auth);
    const batches = await request('/data/batches?item_id=eq.1&select=id,item_id,quantity,is_deleted&order=id', auth);
    snapshots.push({ account, items, batches });
  }
  const [a, b] = snapshots;
  assert.equal(a.items.length, 1);
  assert.match(a.items[0].name, /^Gateway fixture .* edited$/);
  assert.equal(a.batches.length, 1);
  assert.equal(Number(a.batches[0].quantity), 3);
  assert.deepEqual([b.items, b.batches], [[], []]);
  console.log(JSON.stringify(snapshots));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
'@
$probePath = Join-Path $evidence 'probe.cjs'
[IO.File]::WriteAllText($probePath, $probe, $utf8)
$before = Join-Path $evidence 'persistence-before.json'
$after = Join-Path $evidence 'persistence-after.json'

try {
  foreach ($path in @((Split-Path -Parent $state), $state, $data)) {
    $item = Get-Item -LiteralPath $path
    if (!$item.PSIsContainer -or $item.FullName -ine $path -or
        ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw "Unexpected target path: $path"
    }
  }
  if ($data -ieq $oldData -or !(Test-Path -LiteralPath (Join-Path $data 'PG_VERSION') -PathType Leaf)) {
    throw 'Target is not the designated synthetic PostgreSQL data directory'
  }

  $statusBefore = Invoke-LoggedCommand 'target-before' $pgCtl @('status', '-D', $data)
  $listenersBefore = Get-LocalListeners
  $pidBefore = Assert-Target $statusBefore $listenersBefore
  $oldBefore = Get-OldWitness 'before'
  $snapshot = Invoke-LoggedCommand 'probe-before' 'node' @($probePath)
  [IO.File]::WriteAllText($before, ($snapshot -join "`n"), $utf8)

  # Separate files keep the Windows server from holding PowerShell's capture pipe open.
  $restartArgs = 'restart -D "{0}" -m fast -w -t 30 -l "{1}"' -f $data, (Join-Path $state 'postgres.log')
  $restartLog = Join-Path $evidence 'restart.log'
  "$pgCtl $restartArgs" | Set-Content -Encoding UTF8 -LiteralPath $restartLog
  $restart = Start-Process -FilePath $pgCtl -ArgumentList $restartArgs -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $evidence 'restart-stdout.log') `
    -RedirectStandardError (Join-Path $evidence 'restart-stderr.log')
  # Windows PowerShell needs an open process handle to retain the exit code.
  $null = $restart.Handle
  if (!$restart.WaitForExit(65000)) { throw "pg_ctl did not exit. See $restartLog" }
  "EXIT=$($restart.ExitCode)" | Add-Content -Encoding UTF8 -LiteralPath $restartLog
  if ($restart.ExitCode -ne 0) { throw "pg_ctl restart failed. See $restartLog" }
  $statusAfter = Invoke-LoggedCommand 'target-after' $pgCtl @('status', '-D', $data)
  $listenersAfter = Get-LocalListeners
  $pidAfter = Assert-Target $statusAfter $listenersAfter
  if ($pidBefore -eq $pidAfter) { throw 'PostgreSQL PID did not change' }
  foreach ($port in 3000,45433,45434) {
    if (($listenersBefore | Where-Object LocalPort -eq $port).OwningProcess -ne
        ($listenersAfter | Where-Object LocalPort -eq $port).OwningProcess) {
      throw "Unexpected service process change on port $port"
    }
  }
  "PostgreSQL PID $pidBefore -> $pidAfter" | Tee-Object -FilePath (Join-Path $evidence 'pid.log')

  Test-Health 'postgrest-ready' 'http://127.0.0.1:45434/ready'
  Test-Health 'fastify-health' 'http://127.0.0.1:3000/health' '{"ready":true}'
  $snapshot = Invoke-LoggedCommand 'probe-after' 'node' @($probePath)
  [IO.File]::WriteAllText($after, ($snapshot -join "`n"), $utf8)
  $beforeBytes = [IO.File]::ReadAllBytes($before)
  $afterBytes = [IO.File]::ReadAllBytes($after)
  if ([Convert]::ToBase64String($beforeBytes) -cne [Convert]::ToBase64String($afterBytes)) {
    throw 'Before and after snapshots differ'
  }
  "Byte match: $($beforeBytes.Length)" | Tee-Object -FilePath (Join-Path $evidence 'byte-compare.log')
  Get-FileHash -LiteralPath $before,$after | Format-List | Out-String |
    Set-Content -Encoding UTF8 -LiteralPath (Join-Path $evidence 'snapshot-hashes.log')
  if ($oldBefore -cne (Get-OldWitness 'after')) { throw 'Old PostgreSQL evidence changed' }
  Write-Output 'PASS: persistence, household isolation and old-instance checks'
} catch {
  $_ | Out-String | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $evidence 'failure.log')
  throw
}
