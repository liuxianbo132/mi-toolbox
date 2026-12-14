#!/usr/bin/env node
// Only a locally published recovery API and its pinned database may receive this probe.
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs, isDeepStrictEqual } from 'node:util'

const sha = value => createHash('sha256').update(value).digest('hex')
const requireMatch = (ok, reason) => { if (!ok) throw new Error(reason) }

export function request(args, env) {
  const { values: v } = parseArgs({ args, options: {
    project: { type: 'string' }, port: { type: 'string' }, 'run-id': { type: 'string' },
    'backup-sha256': { type: 'string' }, 'token-file': { type: 'string' },
    bind: { type: 'boolean' }, check: { type: 'boolean' }
  } })
  const context = env.MI_FT_CONTEXT || env.DOCKER_CONTEXT || 'default'
  requireMatch(/^[A-Za-z0-9_.-]{1,64}$/.test(context), 'invalid context')
  requireMatch(/^mi-recovered-[a-z0-9-]{1,67}$/.test(v.project || ''), 'invalid recovery target')
  requireMatch(/^[1-9][0-9]{0,4}$/.test(v.port || '') && Number(v.port) <= 65535, 'invalid port')
  requireMatch(/^[a-z0-9-]{8,64}$/.test(v['run-id'] || ''), 'invalid run')
  requireMatch(/^[a-f0-9]{64}$/.test(v['backup-sha256'] || ''), 'invalid backup digest')
  requireMatch([v.bind, v.check, v['token-file']].filter(Boolean).length === 1, 'select one action')
  const root = env.MI_FT_STATE_DIR || join(homedir(), '.mi-family-test')
  return { ...v, context, file: join(root, 'recovery-' + v['run-id'], 'binding.json') }
}

function localDocker(context) {
  return (args, input) => execFileSync('docker', ['--context', context, ...args],
    { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}

export function inspectTarget(v, docker) {
  const host = docker(['context', 'inspect', v.context, '--format', '{{.Endpoints.docker.Host}}'])
  requireMatch(/^(unix:\/\/\/|npipe:\/\/\/\/\.\/pipe\/)/.test(host), 'local Docker context required')
  function service(role) {
    const id = docker(['ps', '--no-trunc', '-q', '--filter', 'label=com.docker.compose.project=' + v.project,
      '--filter', 'label=com.docker.compose.service=' + role])
    requireMatch(/^[a-f0-9]{64}$/.test(id), 'expected one running ' + role)
    return id
  }
  const db = service('db'), api = service('api')
  const inspect = (id, field) => JSON.parse(docker(['inspect', '--format', '{{json .' + field + '}}', id]))
  const mounts = inspect(db, 'Mounts').filter(m => m.Destination === '/var/lib/postgresql/data')
  const volume = v.project + '_pgdata'
  requireMatch(mounts.length === 1 && mounts[0].Type === 'volume' && mounts[0].Name === volume, 'wrong recovery volume')
  const ports = inspect(api, 'NetworkSettings.Ports')
  const bindings = Object.values(ports).flat().filter(Boolean)
  requireMatch(bindings.length === 1 && ports['3000/tcp']?.[0]?.HostIp === '127.0.0.1' &&
    ports['3000/tcp'][0].HostPort === v.port, 'wrong recovery port')
  return { context: v.context, target: v.project, port: v.port, volume, db, api,
    run: v['run-id'], backup: v['backup-sha256'] }
}

export async function run(v, docker = localDocker(v.context), http = fetch, read = readFileSync) {
  const target = inspectTarget(v, docker)
  const sql = input => docker(['exec', '-i', target.db, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'mi_admin', '-d', 'mi_toolbox'], input)
  if (v.bind) {
    // Use the restored server's clock. Restored proofs may never be adopted as this run.
    const started = sql("SELECT floor(extract(epoch FROM clock_timestamp()))::bigint WHERE NOT EXISTS " +
      "(SELECT FROM mi_local.restore_attestation WHERE run_id='" + target.run + "');")
    requireMatch(/^\d{10}$/.test(started), 'run already attested or missing server time')
    return JSON.stringify({ target, started, nonce: randomBytes(32).toString('hex') })
  }
  const raw = read(v.file, 'utf8')
  const saved = JSON.parse(raw)
  requireMatch(isDeepStrictEqual(target, saved.target) && /^\d{10}$/.test(saved.started) &&
    /^[a-f0-9]{64}$/.test(saved.nonce), 'recovery binding mismatch')
  const binding = sha(raw)
  if (v.check) return [binding, saved.started, target.db].join(' ')
  const token = read(v['token-file'], 'utf8').trim()
  requireMatch(token.length > 0, 'empty token file')
  const base = 'http://127.0.0.1:' + target.port
  const get = (path, headers) => http(base + path, { headers, redirect: 'error', signal: AbortSignal.timeout(5000) })
  const health = await get('/health')
  requireMatch(health.status === 200 && (await health.text()).trim() === '{"ready":true}', 'service not ready')
  const probe = await get('/data/households', { authorization: 'Bearer ' + token })
  await probe.text()
  if (![401, 403].includes(probe.status)) throw Object.assign(new Error('session rejection not proven'), { exitCode: 3 })
  requireMatch(isDeepStrictEqual(target, inspectTarget(v, docker)), 'target changed during probe')
  const fingerprint = sha(token)
  // A duplicate never refreshes checked_at. A different proof must fail, not amend the old row.
  const method = 'http-probe:' + sha(binding + ':' + fingerprint)
  const result = sql(`INSERT INTO mi_local.restore_attestation
    (run_id,target,backup_sha256,session_fingerprint,method,service_ready,rejected_probe_count)
    VALUES ('${target.run}','${target.target}','${target.backup}','${fingerprint}','${method}',true,1)
    ON CONFLICT (run_id) DO NOTHING;
    SELECT 'recorded' FROM mi_local.restore_attestation
    WHERE run_id='${target.run}' AND target='${target.target}' AND backup_sha256='${target.backup}'
      AND method='${method}' AND session_fingerprint='${fingerprint}' AND service_ready AND rejected_probe_count >= 1
      AND checked_at >= to_timestamp(${saved.started}) AND checked_at BETWEEN now() - interval '15 minutes' AND now();`)
  requireMatch(result === 'recorded', 'attestation not recorded')
  return JSON.stringify({ attested: true, run_id: target.run, target: target.target, status: probe.status })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(await run(request(process.argv.slice(2), process.env))) }
  catch (err) { console.error('PROBE FAIL:', err.status != null ? 'target inspection or proof conflict' : err.message)
    process.exitCode = err.exitCode || 2 }
}
