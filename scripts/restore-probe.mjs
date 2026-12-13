#!/usr/bin/env node
// 恢复后的“本轮”会话失效探针（离线可续验入口）。
// 步骤：1) 确认目标服务可用；2) 用一份“恢复到旧快照后本应失效”的旧令牌请求受保护接口，必须被拒；
//      3) 只有前两步都成立，才写入本轮绑定记录（run_id + target + backup_sha256 + 会话指纹）。
// 不满足任一条时只打印原因并以非零退出，绝不写“通过”。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: {
  project: { type: 'string' }, port: { type: 'string' }, 'run-id': { type: 'string' },
  'backup-sha256': { type: 'string' }, 'token-file': { type: 'string' },
  container: { type: 'string' }, method: { type: 'string', default: 'http-probe' },
  resume: { type: 'boolean', default: false },
} })
const need = ['project', 'port', 'run-id', 'backup-sha256', 'token-file']
for (const k of need) if (!values[k]) throw new Error('missing --' + k)
if (!/^[a-z0-9-]{8,64}$/.test(values['run-id'])) throw new Error('run-id must match ^[a-z0-9-]{8,64}$')
if (!/^[a-f0-9]{64}$/.test(values['backup-sha256'])) throw new Error('backup-sha256 must be 64 hex chars')
if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(values.project)) throw new Error('project must match ^[a-z0-9][a-z0-9_-]{0,79}$')
if (!/^[a-zA-Z0-9._:/ -]{4,200}$/.test(values.method)) throw new Error('method must match ^[a-zA-Z0-9._:/ -]{4,200}$')

const base = 'http://127.0.0.1:' + values.port
const token = readFileSync(values['token-file'], 'utf8').trim()
if (!token) throw new Error('empty token file')
const fingerprint = createHash('sha256').update(token).digest('hex')

async function main () {
  // 1) 正向确认服务可用
  const health = await fetch(base + '/health', { signal: AbortSignal.timeout(5000) })
  const body = await health.text()
  if (!health.ok || body.trim() !== '{"ready":true}') {
    console.error('PROBE FAIL: service not ready (' + health.status + ' ' + body.slice(0, 80) + ')')
    process.exitCode = 2
    return
  }
  // 2) 旧令牌必须被拒（401/403 都算拒绝；200 说明旧会话仍可用，直接失败）
  const probe = await fetch(base + '/data/households', {
    headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(5000),
  })
  await probe.text().catch(() => {})
  if (probe.status !== 401 && probe.status !== 403) {
    console.error('PROBE FAIL: old session still accepted (status=' + probe.status + '); do not attest')
    process.exitCode = 3
    return
  }
  // 3) 写入本轮绑定记录
  const container = values.container || values.project + '-db-1'
  const sql = `INSERT INTO mi_local.restore_attestation
    (run_id, target, backup_sha256, session_fingerprint, method, service_ready, rejected_probe_count)
    VALUES ('${values['run-id']}', '${values.project}', '${values['backup-sha256']}', '${fingerprint}',
            '${values.method}', true, 1)
    ON CONFLICT (run_id) DO UPDATE SET checked_at = now(), service_ready = true, rejected_probe_count = 1,
      session_fingerprint = EXCLUDED.session_fingerprint, method = EXCLUDED.method;`
  execFileSync('docker', ['exec', '-i', container, 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-U', 'mi_admin',
    '-d', 'mi_toolbox'], { input: sql, stdio: ['pipe', 'inherit', 'inherit'] })
  console.log(JSON.stringify({ attested: true, run_id: values['run-id'], target: values.project,
    backup_sha256: values['backup-sha256'], session_fingerprint: fingerprint, status: probe.status }))
}

main().catch((err) => { console.error('PROBE ERROR: ' + (err && err.message ? err.message : err)); process.exit(1) })
