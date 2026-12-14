import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { request, run } from './restore-probe.mjs'

const sha = value => createHash('sha256').update(value).digest('hex')
const project = 'mi-recovered-offline'
const args = ['--project', project, '--port', '49805', '--run-id', 'test-run-1', '--backup-sha256', sha('fixture')]
const options = (...action) => request([...args, ...action], { MI_FT_CONTEXT: 'desktop-linux' })
const probe = options('--token-file', 'synthetic')
const sql = readFileSync(new URL('../sql/drills/2026-12-13-restore-hardening.sql', import.meta.url), 'utf8')
function fixture() {
  const state = { db: 'a'.repeat(64), api: 'b'.repeat(64), host: 'npipe:////./pipe/dockerDesktopLinuxEngine',
    ip: '127.0.0.1', port: '49805', volume: project + '_pgdata', status: 401, result: 'recorded', hits: 0, writes: [] }
  const docker = (cmd, input) => {
    if (cmd[0] === 'context') return state.host
    if (cmd[0] === 'ps') return state[cmd.at(-1).split('=').at(-1)]
    if (cmd[0] === 'inspect') return JSON.stringify(cmd.at(-1) === state.db
      ? [{ Type: 'volume', Destination: '/var/lib/postgresql/data', Name: state.volume }]
      : { '3000/tcp': [{ HostIp: state.ip, HostPort: state.port }] })
    assert.equal(cmd[2], state.db)
    if (input.startsWith('SELECT floor')) return state.start ?? '1797240000'
    state.writes.push(input)
    return state.result
  }
  const http = async (url, init) => {
    state.hits++
    assert.equal(init.redirect, 'error')
    assert.equal(new URL(url).origin, 'http://127.0.0.1:49805')
    if (url.endsWith('/health')) return { status: state.health ?? 200, text: async () => '{"ready":true}' }
    assert.equal(init.headers.authorization, 'Bearer synthetic')
    if (state.change) state.api = 'f'.repeat(64)
    return { status: state.status, text: async () => '' }
  }
  const execute = v => run(v, docker, http, file => file === 'synthetic' ? 'synthetic' : state.raw)
  return { state, execute, bind: async () => { state.raw = await execute(options('--bind')) } }
}

test('only a verified loopback endpoint receives the synthetic token, proof binds the fingerprint', async () => {
  const { state, bind, execute } = fixture()
  await bind()
  assert.equal(await execute(options('--check')), sha(state.raw) + ' 1797240000 ' + state.db)
  for (const status of [401, 403]) {
    state.status = status
    await execute(probe)
    const query = state.writes.at(-1)
    assert.ok(query.includes('http-probe:' + sha(sha(state.raw) + ':' + sha('synthetic'))))
    assert.doesNotMatch(query, /DO UPDATE|synthetic/)
    assert.match(query, /ON CONFLICT \(run_id\) DO NOTHING/)
    assert.match(query, /checked_at BETWEEN now\(\) - interval '15 minutes' AND now\(\)/)
  }
  assert.match(sql, /a.checked_at >= to_timestamp\(:'started'::bigint\)/)
  assert.ok(sql.includes("a.checked_at BETWEEN now() - interval '15 minutes' AND now()"))
  assert.ok(sql.includes("digest(:'binding' || ':' || a.session_fingerprint"))
  assert.doesNotMatch(sql, /PERFORM public.rotate_invite_code/)
})

test('invalid arguments, remote endpoints, stale runs and mismatches fail before HTTP', async () => {
  for (const port of ['0', '65536', '49805@remote', '49805/path']) {
    assert.throws(() => options('--port', port, '--check'))
  }
  assert.throws(() => options('--container', 'other', '--check'))
  const prior = fixture()
  prior.state.start = ''
  await assert.rejects(prior.bind(), /already attested/)
  for (const patch of [{ port: '49999' }, { ip: '0.0.0.0' }, { host: 'ssh://other' }, { volume: 'other' },
    { api: 'f'.repeat(64) }, { db: 'c'.repeat(64) }, { raw: '' }]) {
    const { state, bind, execute } = fixture()
    await bind()
    Object.assign(state, patch)
    await assert.rejects(execute(probe))
    assert.equal(state.hits, 0)
  }
  for (const patch of [{ 'run-id': 'test-run-2' }, { 'backup-sha256': sha('other') },
    { project: 'mi-recovered-other' }, { context: 'other' }, { port: '49000' }]) {
    const { state, bind, execute } = fixture()
    await bind()
    await assert.rejects(execute({ ...probe, ...patch }))
    assert.equal(state.hits, 0)
  }
})

test('redirects, active sessions, unhealthy service, replaced API or conflicting evidence refuse', async () => {
  for (const patch of [{ status: 302 }, { status: 200 }, { health: 503 }, { health: 307 }, { change: true }, { result: '' }]) {
    const { state, bind, execute } = fixture()
    await bind()
    Object.assign(state, patch)
    await assert.rejects(execute(probe))
    assert.equal(state.writes.length, patch.result === '' ? 1 : 0)
  }
})

// Execute the unchanged entrypoint in a private fixture. No real CLI, database, keys or network.
test('fresh and resume entrypoints pin one backup, refuse missing evidence and never rotate twice', () => {
  const root = mkdtempSync(join(tmpdir(), 'mi-offline-recovery-'))
  const write = (file, data) => writeFileSync(join(root, file), data, { flag: 'wx' })
  mkdirSync(join(root, 'source'))
  mkdirSync(join(root, 'sql/drills'), { recursive: true })
  write('sql/drills/2026-12-13-restore-hardening.sql', sql)
  write('recover-new.sh', readFileSync(new URL('./recover-new.sh', import.meta.url), 'utf8').replaceAll('\r', ''))
  write('backup-encrypted-latest.txt', 'source')
  write('source/db.dump.enc', 'fixture')
  write('source/manifest.txt', 'encrypted_sha256=' + sha('fixture') + '\nexpected_dump_sha256=' + sha('plain') + '\n')
  write('source/counts-from-backup.txt', '1\n')
  write('checks', [...new Set(sql.match(/PASS [a-z-]+/g))].join('\n') + '\n')
  write('family-test-lib.sh', `
FT_STATE_DIR=\${OFFLINE_STATE:-.} FT_ROOT=. FT_EVIDENCE_DIR=. FT_CONTEXT=offline
ft_load_env(){ MI_FT_PROJECT=$MI_FT_RECOVERY_PROJECT; MI_FT_API_PORT=$MI_FT_RECOVERY_PORT; }
ft_winpath(){ echo "$1"; }
ft_service_id(){ echo fixture; }
ft_log(){ :; }
ft_probe_counts(){ echo 1 > "$2"; }
bash(){
  if [[ "$1" == *restore-encrypted.sh ]]; then echo "backup:$2" >> trace; fi
}
docker(){
  case "$3" in
    volume) [[ "$resume" == 1 ]] ;;
    inspect) echo "${project}_pgdata" ;;
    ps) : ;;
    exec) cat >/dev/null; if [[ "$MODE" == pass ]]; then cat checks; else echo 'FAIL run-bound-attestation'; fi ;;
    *) return 99 ;;
  esac
}
ft_compose(){
  case "$1" in
    up|run) : ;;
    exec) cat >> trace ;;
    *) return 99 ;;
  esac
}
node(){
  case "$*" in
    *decrypt*) echo "restore:$4" >> trace; echo synthetic ;;
    *--bind*) echo bound ;;
    *--check*) [[ "$MODE" != mismatch && -s "$run_dir/binding.json" ]] || return 2
      echo "${sha('context')} 1797240000 ${'a'.repeat(64)}" ;;
    *) return 99 ;;
  esac
}
`)
  const bash = process.env.MI_TEST_BASH || (process.platform === 'win32'
    ? join(spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim(), '../../../bin/bash.exe')
    : 'bash')
  const invoke = (resume, mode, expected, overrides = {}) => {
    const p = spawnSync(bash, ['--noprofile', '--norc', 'recover-new.sh', ...(resume ? ['--resume'] : [])], {
      cwd: root, encoding: 'utf8', timeout: 15000, env: {
        PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, MODE: mode,
        MI_FT_RECOVERY_PROJECT: project, MI_FT_RECOVERY_PORT: '49805', MI_FT_ACTIVE_COUNT: '1',
        MI_FT_STRUCTURAL_DIGEST: sha('member'), MI_FT_RUN_ID: 'test-run-1', MI_FT_BACKUP_SHA256: sha('fixture'),
        ...overrides
      }
    })
    assert.equal(p.status, expected, String(p.error || p.stderr || p.stdout))
  }
  invoke(false, 'fail', 3)
  invoke(false, 'pass', 2)
  invoke(true, 'fail', 3)
  invoke(true, 'mismatch', 2)
  invoke(true, 'pass', 2, { MI_FT_BACKUP_SHA256: sha('different') })
  invoke(true, 'pass', 0)
  invoke(true, 'pass', 0)
  invoke(false, 'pass', 2, { MI_FT_RUN_ID: 'test-run-2', MI_FT_BACKUP_SHA256: sha('different') })
  // A forged manifest plus matching caller input still cannot authorize different ciphertext.
  mkdirSync(join(root, 'wrong'))
  write('wrong/db.dump.enc', 'different bytes')
  write('wrong/manifest.txt', readFileSync(join(root, 'source/manifest.txt')))
  write('wrong/counts-from-backup.txt', '1\n')
  write('wrong/backup-encrypted-latest.txt', 'wrong')
  invoke(false, 'pass', 2, { MI_FT_RUN_ID: 'test-run-3', OFFLINE_STATE: 'wrong' })
  const trace = readFileSync(join(root, 'trace'), 'utf8')
  assert.equal(trace.match(/PERFORM public.rotate_invite_code/g)?.length, 1)
  assert.doesNotMatch(trace, /test-run-[23]/)
  assert.equal(trace.match(/(?:backup|restore):\.\/recovery-test-run-1\/db.dump.enc/g)?.length, 2)
})
