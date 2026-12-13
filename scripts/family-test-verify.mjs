// family-test 本机演练断言：令牌负例 + 业务读写 + 家庭隔离。
// 只读运行时 env 中的密钥用于本地签名；证据里不写 token 与密钥。
import { createHmac } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const stateDir = process.env.MI_FT_STATE_DIR || join(homedir(), '.mi-family-test')
const envFile = join(stateDir, 'runtime.env')
const evidenceDir = process.env.MI_FT_EVIDENCE_DIR || resolve('reports/family-deploy-01')
mkdirSync(evidenceDir, { recursive: true })

const env = {}
for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
  if (m) env[m[1]] = m[2]
}
const port = env.MI_FT_API_PORT
const secret = env.MI_FT_JWT_SECRET
const base = `http://127.0.0.1:${port}`
const now = Math.floor(Date.now() / 1000)

const b64url = v => Buffer.from(v).toString('base64url')
function jwt(payload, key = secret) {
  const h = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const p = b64url(JSON.stringify(payload))
  const s = b64url(createHmac('sha256', key).update(`${h}.${p}`).digest())
  return `${h}.${p}.${s}`
}
const token = (sub, over = {}) => jwt({ sub, role: 'authenticated', aud: 'mi-toolbox-local', iat: now - 5, exp: now + 3600, ...over })

async function call(method, path, tok, body) {
  const headers = { Accept: 'application/json' }
  if (tok) headers.Authorization = `Bearer ${tok}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let status = 0, text = ''
  try {
    const r = await fetch(base + path, {
      method, headers, redirect: 'error', signal: AbortSignal.timeout(9000),
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    status = r.status
    text = await r.text()
  } catch (e) {
    status = 0
    text = `ERR:${e.name}`
  }
  let data = null
  try { data = JSON.parse(text) } catch { /* keep raw */ }
  return { status, data }
}

const results = []
function check(name, pass, detail) {
  results.push({ name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} :: ${detail}`)
}

const tokenA = token('mi-local-a')
const tokenB = token('mi-local-b')

const health = await call('GET', '/health')
check('health_200', health.status === 200 && health.data?.ready === true, `status=${health.status}`)

const dev = await call('POST', '/auth/development', null, { account: 'a' })
check('dev_login_disabled', dev.status === 404, `status=${dev.status}`)

const none = await call('GET', '/data/households')
check('no_token_rejected', none.status === 401, `status=${none.status}`)

const badSig = await call('GET', '/data/households', jwt({
  sub: 'mi-local-a', role: 'authenticated', aud: 'mi-toolbox-local', iat: now - 5, exp: now + 3600,
}, 'not-the-real-secret'))
check('bad_signature_rejected', badSig.status === 401, `status=${badSig.status}`)

const expired = await call('GET', '/data/households', token('mi-local-a', { iat: now - 7200, exp: now - 60 }))
check('expired_jwt_rejected', expired.status === 401, `status=${expired.status}`)

const wrongAud = await call('GET', '/data/households', token('mi-local-a', { aud: 'mi-toolbox-other' }))
check('wrong_audience_rejected', wrongAud.status === 401, `status=${wrongAud.status}`)

const aHomes = await call('GET', '/data/households?select=id,name', tokenA)
const bHomes = await call('GET', '/data/households?select=id,name', tokenB)
check('valid_jwt_read', aHomes.status === 200 && Array.isArray(aHomes.data) && aHomes.data.length >= 1,
  `A_households=${Array.isArray(aHomes.data) ? aHomes.data.length : 'n/a'}`)
check('distinct_households', bHomes.status === 200 && Array.isArray(bHomes.data) &&
  bHomes.data.every(h => !aHomes.data.some(x => x.id === h.id)), 'A/B household ids disjoint')

const aHomeId = aHomes.data?.[0]?.id
// 直接 INSERT items/batches 已被列级授权收回；业务写入必须走 create_stock_atomic RPC
const requestId = (await import('node:crypto')).randomUUID()
const payload = {
  p_request_id: requestId,
  p_item: { household_id: aHomeId, name: `FT-SYNTH-${Date.now()}`, category: 'food', unit: '件' },
  p_first_batch: { expiry_date: '2027-12-31', production_date: '2026-12-01', quantity: 2, unit: '件' },
}
const intake = await call('POST', '/data/rpc/create_stock_atomic', tokenA, payload)
const result = Array.isArray(intake.data) ? intake.data[0] : intake.data
const itemId = result?.item_id
// 供 restore.sh 复核“同一条合成记录”
if (itemId) writeFileSync(join(evidenceDir, 'watch-item-id.txt'), String(itemId) + '\n')
check('business_write_item', intake.status === 200 && result?.ok === true && !!itemId,
  `status=${intake.status} ok=${result?.ok} item_id=${itemId ?? 'n/a'}`)
check('business_write_batch', intake.status === 200 && !!result?.batch_id,
  `status=${intake.status} batch_id=${result?.batch_id ?? 'n/a'}`)

const ownRead = await call('GET', `/data/items?id=eq.${itemId}`, tokenA)
check('owner_readback', ownRead.status === 200 && ownRead.data?.length === 1, `status=${ownRead.status} rows=${ownRead.data?.length}`)

const crossRead = await call('GET', `/data/items?id=eq.${itemId}`, tokenB)
check('cross_household_read_denied', crossRead.status === 200 && crossRead.data?.length === 0,
  `status=${crossRead.status} rows=${crossRead.data?.length}`)

const crossWrite = await call('POST', '/data/rpc/create_stock_atomic', tokenB, {
  ...payload, p_request_id: (await import('node:crypto')).randomUUID(),
})
const crossResult = Array.isArray(crossWrite.data) ? crossWrite.data[0] : crossWrite.data
check('cross_household_write_denied', crossWrite.status >= 400 || crossResult?.ok === false,
  `status=${crossWrite.status} ok=${crossResult?.ok} error=${crossResult?.error ?? 'n/a'}`)

const snapshot = {
  generated_at: new Date().toISOString(),
  base,
  environment: 'LOCAL-loopback-family-test (synthetic households mi-local-a/b)',
  git_head: (await import('node:child_process')).execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim(),
  summary: { total: results.length, passed: results.filter(r => r.pass).length },
  results,
}
writeFileSync(join(evidenceDir, 'verify.json'), JSON.stringify(snapshot, null, 2) + '\n')
console.log(`SUMMARY ${snapshot.summary.passed}/${snapshot.summary.total} PASS`)
process.exit(results.every(r => r.pass) ? 0 : 1)
