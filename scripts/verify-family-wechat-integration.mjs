import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'sql/migrations.json'), 'utf8'))
const expectedVersion = ['1', ...manifest.late.map(name => String(Number(name.slice(0, 2))))].join(',')
assert.match(expectedVersion, /^1(?:,\d+)+$/)
const fixture = mkdtempSync(join(tmpdir(), 'mi-family-integration-'))
const evidence = resolve(process.argv[2] ?? join(root, 'reports/family-wechat-integration'))
mkdirSync(evidence, { recursive: true })
const runId = randomBytes(4).toString('hex')
const runEvidence = join(evidence, runId)
mkdirSync(runEvidence)
const base = 'mi-family-wechat-verify-' + runId
const baselineProject = base + '-upgrade'
const freshProject = base + '-fresh'
const context = process.env.MI_TEST_DOCKER_CONTEXT ?? 'desktop-linux'
const bash = process.env.MI_TEST_BASH ?? 'bash'
const candidate = process.env.MI_TEST_CANDIDATE_IMAGE ?? 'mi-codex:rc6'
const baseline = process.env.MI_TEST_BASELINE_IMAGE ?? 'mi-family-wechat-integration:b479e09-task-9f5bc8a4'
const projects = [baselineProject, freshProject]
const networkBase = process.env.MI_TEST_SUBNET_PREFIX
const overrides = {}
if (networkBase) {
  assert.match(networkBase, /^10\.\d{1,3}\.\d{1,3}$/)
  for (const [i,project] of projects.entries()) {
    const net = start => ({ipam:{config:[{subnet:networkBase+'.'+start+'/28'}]}})
    overrides[project] = join(fixture,project+'.yaml')
    writeFileSync(overrides[project], JSON.stringify({networks:{internal:net(32*i),edge:net(32*i+16)}}))
  }
}
const checks = []
const ports = []
const images = {}
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(MI_|COMPOSE_)/i.test(key)))
const hex = (bytes = 32) => randomBytes(bytes).toString('hex')
const keys = {
  MI_FT_DB_PASSWORD: hex(), MI_FT_REST_PASSWORD: hex(), MI_FT_JOBS_PASSWORD: hex(), MI_FT_JWT_SECRET: hex(),
}
const auth = {
  MI_WECHAT_LOGIN_ENABLED: '1',
  MI_WECHAT_APP_ID: 'wx1111111111111111',
  MI_WECHAT_APP_SECRET: hex(16),
  MI_WECHAT_IDENTITY_HMAC_KEY: hex(),
  MI_WECHAT_DB_PASSWORD: hex(),
}
const envFile = join(fixture, 'runtime.env')
const stub = join(fixture, 'upstream.mjs')

function sanitize(text) {
  for (const value of [...Object.values(keys), auth.MI_WECHAT_APP_SECRET, auth.MI_WECHAT_IDENTITY_HMAC_KEY,
    auth.MI_WECHAT_DB_PASSWORD]) text = text.replaceAll(value, '<redacted>')
  return text.replace(/\b[a-f0-9]{64}\b/gi, '<redacted-hex>').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<redacted-jwt>')
}

function run(command, args, { vars = {}, input } = {}) {
  const result = spawnSync(command, args, { cwd: root, env: { ...env, ...vars }, input, encoding: 'utf8', timeout: 90_000 })
  if (result.error || result.status !== 0) {
    throw new Error(sanitize(command + ' failed: ' + (result.error?.message ?? result.stderr + result.stdout)))
  }
  return result.stdout.trim()
}

function docker(args, options) {
  return run('docker', ['--context', context, ...args], options)
}

function compose(project, args, options) {
  return docker(['compose', '--env-file', envFile, '-p', project, '-f', 'compose.family-test.yaml',
    ...(overrides[project] ? ['-f',overrides[project]] : []), ...args], options)
}

function sql(project, input) {
  return compose(project, ['exec', '-T', 'db', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'mi_admin',
    '-d', 'mi_toolbox'], { input })
}

function version(project) {
  return sql(project, "SELECT string_agg(version::text, ',' ORDER BY version) FROM mi_local.initialized;")
}

function composeVars(image, port, additional = {}) {
  return { MI_FT_API_IMAGE: image, MI_FT_API_PORT: String(port), ...additional }
}

function pass(name, details = {}) {
  checks.push({ name, ...details })
  console.log('PASS ' + name)
}

async function freePort() {
  let port
  do {
    const socket = createServer()
    await new Promise((resolve, reject) => socket.once('error', reject).listen(0, '127.0.0.1', resolve))
    port = socket.address().port
    await new Promise(resolve => socket.close(resolve))
  } while (ports.includes(port))
  ports.push(port)
  return port
}

function request(port, path, token, payload) {
  return fetch('http://127.0.0.1:' + port + path, {
    method: payload === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
}

async function ready(port) {
  for (let i = 0; i < 40; i++) {
    const response = await request(port, '/health').catch(() => null)
    if (response?.ok && (await response.json()).ready) return
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  throw new Error('API never became ready on its loopback port')
}

function syncFixture(project, port) {
  writeFileSync(envFile, Object.entries({
    MI_FT_PROJECT: project, MI_FT_API_PORT: port, MI_FT_API_IMAGE: baseline, ...keys,
  }).map(([key, value]) => key + '=' + value).join('\n') + '\n', { mode: 0o600 })
}

function verifyBindings(project, port) {
  const ids = compose(project, ['ps', '-aq']).split(/\s+/)
  const entries = docker(['inspect', '--format',
    '{{index .Config.Labels "com.docker.compose.service"}}|{{json .HostConfig.PortBindings}}|{{json .NetworkSettings.Networks}}|{{.HostConfig.NetworkMode}}',
    ...ids]).split(/\r?\n/)
  const seen = new Set()
  for (const entry of entries) {
    const [service, bindings, networks, mode] = entry.split('|')
    seen.add(service)
    assert.deepEqual(JSON.parse(bindings) ?? {}, service === 'api'
      ? { '3000/tcp': [{ HostIp: '127.0.0.1', HostPort: String(port) }] } : {})
    if (service === 'init') {
      assert.equal(mode, project + '_internal')
    } else {
      assert.deepEqual(Object.keys(JSON.parse(networks)).sort(), service === 'api'
        ? [project + '_edge', project + '_internal'] : [project + '_internal'])
    }
  }
  assert.deepEqual([...seen].sort(), ['api', 'db', 'init', 'rest'])
  assert.equal(docker(['network', 'inspect', '--format', '{{.Internal}}', project + '_internal']), 'true')
}

function dbVolume(project) {
  return docker(['inspect', '--format', '{{range .Mounts}}{{.Name}}{{end}}', project + '-db-1'])
}

function jwt(sub) {
  const json = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const h = json({ alg: 'HS256', typ: 'JWT' })
  const p = json({ sub, role: 'authenticated', aud: 'mi-toolbox-local', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 300 })
  return h + '.' + p + '.' + createHmac('sha256', keys.MI_FT_JWT_SECRET).update(h + '.' + p).digest('base64url')
}

function interceptUpstream() {
  const realFetch = globalThis.fetch
  globalThis.fetch = async (input, options) => {
    const url = new URL(input)
    if (['http://rest:3000', 'http://rest:3001'].includes(url.origin)) return realFetch(input, options)
    if (url.origin !== 'https://api.weixin.qq.com' || url.pathname !== '/sns/jscode2session'
      || url.searchParams.get('appid') !== process.env.MI_WECHAT_APP_ID
      || url.searchParams.get('secret') !== process.env.MI_WECHAT_APP_SECRET
      || url.searchParams.get('grant_type') !== 'authorization_code' || options.redirect !== 'error') {
      throw new Error('Unexpected request blocked by local verifier')
    }
    const code = url.searchParams.get('js_code')
    if (code === 'used') return Response.json({ errcode: 40163 })
    return Response.json({ openid: 'synthetic-openid-' + code, session_key: 'synthetic-session-key' })
  }
}

async function login(port, code, user) {
  const response = await request(port, '/auth/wechat', undefined, { code })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = await response.json()
  assert.equal(body.user.id, user)
  assert.deepEqual(Object.keys(body).sort(), ['accessToken', 'expiresAt', 'user'])
  return body.accessToken
}

const scriptEnv = { MI_FT_STATE_DIR: fixture, MI_FT_EVIDENCE_DIR: runEvidence, MI_FT_CONTEXT: context }
if (networkBase) scriptEnv.MI_FT_COMPOSE_OVERRIDE = overrides[baselineProject]
let failure
try {
  for (const [label, image] of Object.entries({ baseline, candidate })) {
    images[label] = { tag: image, id: docker(['image', 'inspect', '--format', '{{.Id}}', image]) }
  }
  assert.notEqual(images.baseline.id, images.candidate.id)
  const freshPort = await freePort()
  syncFixture(freshProject, freshPort)
  compose(freshProject, ['up', '-d', '--no-build', '--pull', 'never', '--wait'], {
    vars: composeVars(candidate, freshPort),
  })
  await ready(freshPort)
  assert.equal((await request(freshPort, '/auth/wechat', undefined, { code: 'off' })).status, 404)
  assert.equal((await request(freshPort, '/auth/development', undefined, {})).status, 404)
  assert.equal(version(freshProject), expectedVersion)
  assert.equal(sql(freshProject, 'SELECT count(*) FROM mi_stage.wechat_identity;'), '0')
  assert.equal(sql(freshProject, 'SELECT count(*) FROM public.households;'), '0')
  verifyBindings(freshProject, freshPort)
  pass('fresh family-test startup with WeChat and development login disabled', { port: freshPort, version: expectedVersion })

  for (const [suffix, config, expected] of [
    ['missing', { MI_WECHAT_APP_SECRET: '' }, 'MI_WECHAT_APP_SECRET'],
    ['invalid', { MI_WECHAT_LOGIN_ENABLED: 'true' }, 'MI_WECHAT_LOGIN_ENABLED'],
    ['substitute', { MI_WECHAT_VERIFY_SUBSTITUTE: '1' }, 'verification or development login flags'],
    ['db', {}, 'WeChat identity database unavailable'],
  ]) {
    const name = freshProject + '-' + suffix
    compose(freshProject, ['run', '-d', '--no-deps', '--pull', 'never', '--name', name, 'api'], {
      vars: composeVars(candidate, freshPort, { ...auth, ...config }),
    })
    assert.equal(docker(['wait', name]), '1')
    const error = spawnSync('docker', ['--context', context, 'logs', name], { env, encoding: 'utf8' }).stderr
    assert.ok(error.includes(expected), 'Missing error label for ' + suffix)
    for (const credential of [auth.MI_WECHAT_APP_SECRET, auth.MI_WECHAT_DB_PASSWORD, auth.MI_WECHAT_IDENTITY_HMAC_KEY]) {
      assert.ok(!error.includes(credential), 'Startup error contained a credential')
    }
  }
  pass('configured Compose API fails closed for missing secret, invalid flag, substitute marker and unusable DB role')

  const oldPort = await freePort()
  const newPort = await freePort()
  const authPort = await freePort()
  syncFixture(baselineProject, oldPort)
  compose(baselineProject, ['up', '-d', '--no-build', '--pull', 'never', '--wait'])
  assert.equal(version(baselineProject), '1')
  const sourceVolume = dbVolume(baselineProject)
  verifyBindings(baselineProject, oldPort)
  const legacyKey = createHash('sha256').update(JSON.stringify([auth.MI_WECHAT_APP_ID, 'synthetic-openid-alpha'])).digest('hex')
  sql(baselineProject, `CREATE SCHEMA mi_stage;
    CREATE TABLE mi_stage.identity (identity_key text PRIMARY KEY, user_id text NOT NULL, display_name text NOT NULL);
    INSERT INTO mi_stage.identity VALUES ('${legacyKey}', 'verify-approv-a', 'Synthetic A');
    BEGIN; SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claims', '{"sub":"verify-approv-a"}', true);
    SELECT public.create_household('Synthetic auth A');
    SELECT set_config('request.jwt.claims', '{"sub":"verify-approv-b"}', true);
    SELECT public.create_household('Synthetic auth B'); COMMIT;`)
  console.log(run(process.execPath, ['scripts/family-test-verify.mjs'], { vars: scriptEnv }))
  const itemId = Number(readFileSync(join(runEvidence, 'watch-item-id.txt'), 'utf8'))
  const itemPath = '/data/items?select=id,name&id=eq.' + itemId
  const before = await (await request(oldPort, itemPath, jwt('mi-local-a'))).json()
  assert.equal(before.length, 1)
  assert.equal(before[0].id, itemId)
  console.log(run(bash, ['scripts/backup.sh'], { vars: scriptEnv }).replace(/sha256=[\da-f]+ record_id=(\d+) fingerprint=[\da-f]+/, 'snapshot digest and fingerprint recorded for item $1'))
  const backupEvidence = readFileSync(join(runEvidence, 'backup.txt'), 'utf8')
  assert.match(backupEvidence, /backup: OK/)
  assert.match(backupEvidence, /^dump_sha256=[a-f0-9]{64}$/m)
  pass('pre-upgrade backup passed dump restore probe and captured the existing item', { sourceVolume, itemId })

  const upgradeVars = composeVars(candidate, oldPort, { MI_WECHAT_DB_PASSWORD: auth.MI_WECHAT_DB_PASSWORD })
  for (const suffix of ['migration', 'migration-replay']) {
    compose(baselineProject, ['run', '-T', '--no-deps', '--pull', 'never', '--name', baselineProject + '-' + suffix, 'init'],
      { vars: upgradeVars })
  }
  assert.equal(version(baselineProject), expectedVersion)
  assert.equal(dbVolume(baselineProject), sourceVolume)
  assert.equal(sql(baselineProject, 'SELECT count(*) FROM mi_stage.identity; SELECT count(*) FROM mi_stage.wechat_identity;'), '1\n0')
  const nextApi = baselineProject + '-upgraded-api'
  compose(baselineProject, ['run', '-d', '--no-deps', '--pull', 'never', '--name', nextApi,
    '-p', '127.0.0.1:' + newPort + ':3000', 'api'], { vars: upgradeVars })
  await ready(newPort)
  assert.equal(docker(['inspect', '--format', '{{.Image}}', nextApi]), images.candidate.id)
  assert.equal((await request(newPort, '/auth/wechat', undefined, { code: 'off' })).status, 404)
  assert.deepEqual(await (await request(newPort, itemPath, jwt('mi-local-a'))).json(), before)
  assert.deepEqual(await (await request(oldPort, itemPath, jwt('mi-local-a'))).json(), before)
  pass('same-volume upgrade and migration replay preserve the item on new and old API images', {
    initialVersion: '1', upgradedVersion: expectedVersion, itemId, sourceVolume, newPort,
  })

  const directKey = createHmac('sha256', Buffer.from(auth.MI_WECHAT_IDENTITY_HMAC_KEY, 'hex'))
    .update(auth.MI_WECHAT_APP_ID + '|synthetic-openid-beta').digest('hex')
  sql(baselineProject, `INSERT INTO mi_stage.wechat_identity (legacy_key, user_id, display_name)
    SELECT identity_key, user_id, display_name FROM mi_stage.identity WHERE identity_key = '${legacyKey}';`)
  const mapFile = join(runEvidence,'synthetic-input.json')
  const mapOutput = join(runEvidence,'synthetic-identity.sql')
  const approved = { userId:'verify-approv-b',openId:'synthetic-openid-beta',name:'Synthetic B',existing:true,approved:true }
  const prepare = row => {
    writeFileSync(mapFile, JSON.stringify({ appId:auth.MI_WECHAT_APP_ID,approvedMappings:[row] }))
    run(process.execPath,['scripts/prepare-identities.mjs',mapFile,mapOutput],{vars:auth})
  }
  assert.throws(()=>prepare({...approved,approved:false}),/REFUSED/)
  prepare(approved)
  const prepared=readFileSync(mapOutput,'utf8')
  assert.ok(!prepared.includes(approved.openId) && prepared.includes(directKey))
  assert.throws(()=>sql(baselineProject,prepared),/approval required/)
  for(let i=0;i<2;i++)sql(baselineProject,"SET mi.identity_scope='approved';\n"+prepared)
  pass('offline identity approval, HMAC, scope guard and idempotent reimport')
  writeFileSync(stub, '(' + interceptUpstream.toString() + ')()\n')
  const loginApi = baselineProject + '-auth-api'
  compose(baselineProject, ['run', '-d', '--no-deps', '--pull', 'never', '--name', loginApi,
    '-p', '127.0.0.1:' + authPort + ':3000', '--volume', stub + ':/tmp/wechat-upstream-verifier.mjs:ro',
    'api', 'node', '--import', '/tmp/wechat-upstream-verifier.mjs', 'dist/index.js'], {
    vars: composeVars(candidate, oldPort, auth),
  })
  await ready(authPort)
  const tokenA = await login(authPort, 'alpha', 'verify-approv-a')
  const tokenB = await login(authPort, 'beta', 'verify-approv-b')
  assert.equal((await request(authPort, '/auth/development', undefined, {})).status, 404)
  assert.equal((await request(authPort, '/auth/wechat', undefined, { code: 'unknown' })).status, 403)
  assert.equal((await request(authPort, '/auth/wechat', undefined, { code: 'used' })).status, 401)
  assert.equal(sql(baselineProject, "SELECT count(*) FROM mi_stage.wechat_identity WHERE user_id='verify-approv-a' AND identity_key IS NOT NULL;"), '1')
  const list = '/data/households?select=id,name'
  const homeA = await (await request(authPort, list, tokenA)).json()
  const homeB = await (await request(authPort, list, tokenB)).json()
  assert.deepEqual(homeA.map(row => row.name), ['Synthetic auth A'])
  assert.deepEqual(homeB.map(row => row.name), ['Synthetic auth B'])
  assert.notEqual(homeA[0].id, homeB[0].id)
  assert.deepEqual(await (await request(authPort, list + '&id=eq.' + homeA[0].id, tokenB)).json(), [])
  const cross = await request(authPort, '/data/rpc/create_stock_atomic', tokenB, {
    p_request_id: randomUUID(),
    p_item: { household_id: homeA[0].id, name: 'Synthetic unauthorized item', category: 'food', unit: 'item' },
    p_first_batch: { expiry_date: '2027-12-31', production_date: '2026-12-01', quantity: 2, unit: 'item' },
  })
  assert.equal(cross.status, 200)
  const denied = await cross.json()
  assert.equal((Array.isArray(denied) ? denied[0] : denied).error, 'invalid_household')
  const log = docker(['logs', loginApi])
  for (const sensitive of [tokenA, tokenB, auth.MI_WECHAT_APP_SECRET, auth.MI_WECHAT_DB_PASSWORD,
    auth.MI_WECHAT_IDENTITY_HMAC_KEY, legacyKey, directKey, 'synthetic-openid-alpha', 'synthetic-session-key']) {
    assert.ok(!log.includes(sensitive), 'Credential or identity leaked in API logs')
  }
  pass('locally injected upstream, approved legacy and direct logins, unknown denial, cross-household read and write denied', { authPort })

  console.log(run(bash, ['scripts/restore.sh'], { vars: scriptEnv }))
  const restoreDir = readdirSync(runEvidence).find(name => /^restore-\d/.test(name))
  const restore = readFileSync(join(runEvidence, restoreDir, 'restore.txt'), 'utf8')
  assert.match(restore, /same_record_check=PASS\s+count_match=PASS\s+digest_check=PASS/)
  const restoredVolume = /^target_volume=(\S+)/m.exec(restore)[1]
  const restoredContainer = /^target_container=(\S+)/m.exec(restore)[1]
  assert.equal(readFileSync(join(runEvidence,restoreDir,'counts.txt'),'utf8').trim().split(/\r?\n/).length,13)
  assert.equal(restoredVolume,docker(['inspect','--format','{{range .Mounts}}{{.Name}}{{end}}',restoredContainer]))
  assert.notEqual(restoredVolume, sourceVolume)
  assert.equal(docker(['inspect', '--format', '{{.HostConfig.NetworkMode}}', restoredContainer]), 'none')
  assert.equal(dbVolume(baselineProject), sourceVolume)
  const restoredSchema = docker(['exec', restoredContainer, 'psql', '-XAtq', '-U', 'mi_admin', '-d', 'mi_toolbox',
    '-c', "SELECT version FROM mi_local.initialized; SELECT to_regclass('mi_stage.wechat_identity') IS NULL;"])
  assert.equal(restoredSchema.replaceAll('\r', ''), '1\nt')
  assert.equal(version(baselineProject), expectedVersion)
  pass('verified pre-upgrade recovery into a separate networkless volume while the source stays at ' + expectedVersion, {
    sourceVolume, restoredVolume, restoredContainer, restoredVersion: '1', itemId,
  })

  const upgradedBackup = run(bash, ['scripts/backup.sh'], { vars: scriptEnv })
  assert.match(upgradedBackup, /backup OK/)
  const postUpgradeProbe = [...readFileSync(join(runEvidence, 'backup.txt'), 'utf8')
    .matchAll(/^probe_container=(\S+)/gm)].at(-1)[1]
  const restoredIdentities = docker(['exec', postUpgradeProbe, 'psql', '-XAtq', '-U', 'mi_admin', '-d', 'mi_toolbox',
    '-c', "SELECT count(*) FROM mi_stage.wechat_identity; SELECT has_function_privilege('mi_local_wechat', 'mi_stage.bind_wechat_identity(text,text)', 'EXECUTE');"])
  assert.equal(restoredIdentities.replaceAll('\r', ''), '2\nt')
  pass('post-upgrade backup probe restores approved mappings and the role grant without a role password', { postUpgradeProbe })
  assert.match(run(bash,['scripts/backup-encrypted.sh'],{ vars:scriptEnv }), /encrypted backup OK/)
  assert.match(run(bash,['scripts/restore-encrypted.sh'],{ vars:scriptEnv }), /encrypted restore OK/)
  const counts = readFileSync(join(runEvidence,'restore-encrypted-counts.txt'),'utf8').trim().split(/\r?\n/)
  assert.equal(counts.length,16)
  assert.ok(counts.includes('wechat_identities|2'))
  assert.ok(counts.includes('items|1'))
  pass('encrypted restore, 16 counts, identity and role checks')
  // Additional integration-only identity. Never write it to a real server.
  const guest = jwt('verify-member-c')
  const rpc = async (token, name, payload = {}) => {
    const result = await request(authPort,'/data/rpc/'+name,token,payload)
    assert.equal(result.status,200,name)
    return result.json()
  }
  const [invitation] = await (await request(authPort,'/data/households?select=invite_code',tokenA)).json()
  const joinArgs = { p_code:invitation.invite_code }
  assert.equal(await rpc(guest,'join_household',{p_code:'bad'}),'not_found')
  assert.equal(await rpc(guest,'join_household',joinArgs),'ok')
  assert.equal(await rpc(guest,'join_household',joinArgs),'already_joined')
  const shared = await rpc(guest,'create_stock_atomic',{
    p_request_id:randomUUID(),p_item:{household_id:homeA[0].id,name:'Shared fixture',category:'food',unit:'box'},
    p_first_batch:{expiry_date:'2030-01-01',quantity:1,unit:'box',status:'active'},
  })
  assert.equal(shared.ok,true)
  const visible = async token => (await (await request(authPort,'/data/items?select=id&id=eq.'+shared.item_id,token)).json()).length
  assert.equal(await visible(tokenA),1)
  assert.equal(await visible(tokenB),0)
  const [membership] = await (await request(authPort,'/data/members?select=id&owner_id=eq.verify-member-c',tokenA)).json()
  assert.equal(await rpc(tokenB,'remove_member',{p_member_id:membership.id}),'not_found')
  assert.equal(await rpc(tokenA,'remove_member',{p_member_id:membership.id}),'ok')
  assert.equal(await visible(guest),0)
  // 移除成员后旧邀请码必须失效（18-invite-rotation.sql），户主取新码后才能再邀请
  assert.equal(await rpc(guest,'join_household',joinArgs),'not_found')
  const [rotated] = await (await request(authPort,'/data/households?select=invite_code',tokenA)).json()
  assert.notEqual(rotated.invite_code, invitation.invite_code)
  assert.equal(await rpc(guest,'join_household',{p_code:rotated.invite_code}),'ok')
  assert.equal(await visible(guest),1)
  assert.equal(await rpc(guest,'leave_household'),'ok')
  assert.equal(await visible(guest),0)
  assert.equal(await rpc(tokenA,'leave_household'),'owner_cannot_leave')
  pass('invite, duplicate join, shared write, non-owner isolation, removal, rejoin, leave and owner protection')
  const otherDevice = await login(authPort, 'alpha', 'verify-approv-a')
  assert.notEqual(tokenA, otherDevice)
  assert.equal((await request(authPort, '/auth/logout', tokenA, {})).status, 204)
  docker(['restart',loginApi])
  await ready(authPort)
  assert.equal((await request(authPort, list, tokenA)).status, 401)
  assert.equal((await request(authPort, list, otherDevice)).status, 200)
  pass('logout survives API restart and keeps the second device signed in')
} catch (error) {
  failure = sanitize(error.message)
  console.error('FAIL ' + failure)
} finally {
  const containers = docker(['ps', '--format', '{{.Names}}']).split(/\r?\n/)
    .filter(name => projects.some(project => name.startsWith(project + '-')))
  if (containers.length) docker(['stop', ...containers])
  writeFileSync(join(runEvidence, 'RESULT.json'), JSON.stringify({
    runId, projects, ports, images, checks, failure, resourcesRetained: true, stoppedContainers: containers,
  }, null, 2) + '\n')
  console.log('Evidence ' + runEvidence)
}
if (failure) process.exitCode = 1
