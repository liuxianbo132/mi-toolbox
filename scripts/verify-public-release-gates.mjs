import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve('.')
const serverRequire = createRequire(resolve('server/package.json'))
const Fastify = serverRequire('fastify')
const sharp = serverRequire('sharp')

const results = []
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      results.push({ name, pass: true })
      console.log(`PASS ${name}`)
    })
    .catch((err) => {
      results.push({ name, pass: false, error: err instanceof Error ? err.message : String(err) })
      console.error(`FAIL ${name} :: ${err instanceof Error ? err.message : String(err)}`)
      throw err
    })
}

async function main() {
  // 1. SQL 22 登记与 drift 探针检查
  await check('sql22_manifest_and_grants', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'sql/migrations.json'), 'utf8'))
    assert.ok(manifest.late.includes('22-public-wechat-auto-register'), 'late must include 22-public-wechat-auto-register')
    assert.ok(manifest.drift['22-public-wechat-auto-register'], 'drift must include 22-public-wechat-auto-register')

    const sql22 = readFileSync(join(ROOT, 'sql/22-public-wechat-auto-register.sql'), 'utf8')
    assert.match(sql22, /CREATE OR REPLACE FUNCTION mi_stage\.bind_or_register_wechat_identity/)
    assert.match(sql22, /SECURITY DEFINER/)
    assert.match(sql22, /SET search_path = ''/)
    assert.match(sql22, /'wxu-' \|\| substr\(current_key, 1, 24\)/)
    assert.match(sql22, /ON CONFLICT DO NOTHING/)
    assert.match(sql22, /CREATE TABLE mi_local\.vision_daily_usage/)
    assert.match(sql22, /REVOKE ALL ON TABLE mi_local\.vision_daily_usage FROM PUBLIC, anon, authenticated/)
    assert.match(sql22, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE mi_local\.vision_daily_usage TO mi_local_job/)
    assert.match(sql22, /CREATE OR REPLACE FUNCTION mi_local\.voice_household_summary\(target_household_id bigint\)/)
    assert.match(sql22, /GRANT EXECUTE ON FUNCTION mi_local\.voice_household_summary\(bigint\) TO mi_local_job/)
  })

  // 2. build-mini.mjs release 档位构建与安全校验
  await check('build_mini_release_profile', () => {
    const scratchParent = mkdtempSync(join(tmpdir(), 'mi-release-gate-'))
    const releaseDir = join(scratchParent, 'release-out')
    const badHttpDir = join(scratchParent, 'bad-http-out')
    try {
      const stdout = execFileSync(
        process.execPath,
        [join(ROOT, 'scripts/build-mini.mjs'), 'release', 'https://api.xiaomifamily.example', releaseDir],
        { encoding: 'utf8' },
      )
      const summary = JSON.parse(stdout.trim())
      assert.equal(summary.profile, 'release')
      assert.equal(summary.urlCheck, true)

      const srcProject = JSON.parse(readFileSync(join(ROOT, 'project.config.json'), 'utf8'))
      const outProject = JSON.parse(readFileSync(join(releaseDir, 'project.config.json'), 'utf8'))
      assert.equal(outProject.appid, srcProject.appid)
      assert.equal(outProject.projectname, 'mi-independent-release')
      assert.equal(outProject.setting.urlCheck, true)
      assert.equal(existsSync(join(releaseDir, 'utils/local-auth.js')), false)
      assert.equal(existsSync(join(releaseDir, 'components/login-panel')), false)

      let failedHttp = false
      try {
        execFileSync(
          process.execPath,
          [join(ROOT, 'scripts/build-mini.mjs'), 'release', 'http://127.0.0.1:45510', badHttpDir],
          { encoding: 'utf8', stdio: 'pipe' },
        )
      } catch {
        failedHttp = true
      }
      assert.equal(failedHttp, true, 'release profile must reject http origin')
    } finally {
      rmSync(scratchParent, { recursive: true, force: true })
    }
  })

  // 3. 微信自动注册开关 MI_WECHAT_AUTO_REGISTER（默认 0、1 放行、非法报错）
  await check('wechat_auto_register_switch', async () => {
    const { readWechatConfig } = await import('../server/dist/wechat-auth.mjs')
    const { bindIdentity } = await import('../server/dist/wechat-identity.mjs')
    const baseEnv = {
      MI_WECHAT_LOGIN_ENABLED: '1',
      MI_WECHAT_APP_ID: 'wx1234567890abcdef',
      MI_WECHAT_APP_SECRET: '0123456789abcdef0123456789abcdef',
      MI_WECHAT_IDENTITY_HMAC_KEY: 'a'.repeat(64),
      MI_WECHAT_DB_URL: `postgres://mi_local_wechat:${'b'.repeat(64)}@db:5432/mi_toolbox`,
    }

    const defaultCfg = readWechatConfig({ ...baseEnv })
    assert.equal(defaultCfg.autoRegister, false, 'default MI_WECHAT_AUTO_REGISTER must be false')
    const zeroCfg = readWechatConfig({ ...baseEnv, MI_WECHAT_AUTO_REGISTER: '0' })
    assert.equal(zeroCfg.autoRegister, false)
    const oneCfg = readWechatConfig({ ...baseEnv, MI_WECHAT_AUTO_REGISTER: '1' })
    assert.equal(oneCfg.autoRegister, true)
    assert.throws(() => readWechatConfig({ ...baseEnv, MI_WECHAT_AUTO_REGISTER: '2' }), /MI_WECHAT_AUTO_REGISTER/)
    assert.throws(() => readWechatConfig({ ...baseEnv, MI_WECHAT_AUTO_REGISTER: 'true' }), /MI_WECHAT_AUTO_REGISTER/)

    const queries = []
    const fakeDb = {
      async query(sql, params) {
        queries.push({ sql, params })
        return { rows: [{ id: 'wxu-test01', name: '家庭成员' }] }
      },
    }

    await bindIdentity(fakeDb, defaultCfg, 'openid_alpha_001')
    assert.match(queries[0].sql, /mi_stage\.bind_wechat_identity\(\$1, \$2\)/)
    assert.equal(queries[0].params.length, 2)

    await bindIdentity(fakeDb, oneCfg, 'openid_beta_002')
    assert.match(queries[1].sql, /mi_stage\.bind_or_register_wechat_identity\(\$1, \$2, \$3\)/)
    assert.equal(queries[1].params.length, 3)
  })

  // 4. AI 识图每日免费配额护栏（默认 15 次/自然日、第 16 次 429、分用户隔离、0 不限、失败退还）
  await check('vision_daily_quota_guard', async () => {
    const { readVisionDailyQuota, registerVision, getShanghaiDateString } = await import('../server/dist/vision.js')

    assert.equal(readVisionDailyQuota({}), 15)
    assert.equal(readVisionDailyQuota({ MI_VISION_DAILY_QUOTA: '' }), 15)
    assert.equal(readVisionDailyQuota({ MI_VISION_DAILY_QUOTA: '0' }), 0)
    assert.equal(readVisionDailyQuota({ MI_VISION_DAILY_QUOTA: '1000' }), 1000)
    assert.throws(() => readVisionDailyQuota({ MI_VISION_DAILY_QUOTA: '-1' }), /MI_VISION_DAILY_QUOTA/)
    assert.throws(() => readVisionDailyQuota({ MI_VISION_DAILY_QUOTA: '1001' }), /MI_VISION_DAILY_QUOTA/)
    assert.throws(() => readVisionDailyQuota({ MI_VISION_DAILY_QUOTA: 'abc' }), /MI_VISION_DAILY_QUOTA/)
    assert.match(getShanghaiDateString(), /^\d{4}-\d{2}-\d{2}$/)

    // 启动本地模拟 OpenAI 兼容上游
    let upstreamFailNext = false
    const upstreamServer = createServer((req, res) => {
      req.resume()
      req.on('end', () => {
        if (upstreamFailNext) {
          upstreamFailNext = false
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ choices: [{ message: { content: 'not-a-json' } }] }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                name: '纯牛奶',
                category: 'food',
                brand: '测试牌',
                spec: '250ml',
                unit: '盒',
                quantity: 1,
                barcode: null,
                expiryDate: '2027-01-01',
                productionDate: null,
                shelfLifeDays: null,
                storageCondition: '冷藏',
                noExpiry: false,
                uncertainFields: [],
              }),
            },
          }],
        }))
      })
    })
    await new Promise((r) => upstreamServer.listen(0, '127.0.0.1', r))
    const { port } = upstreamServer.address()

    const savedEnv = {
      MI_VISION_PROVIDER: process.env.MI_VISION_PROVIDER,
      MI_VISION_API_KEY: process.env.MI_VISION_API_KEY,
      MI_VISION_BASE_URL: process.env.MI_VISION_BASE_URL,
      MI_VISION_MODEL: process.env.MI_VISION_MODEL,
      MI_VISION_ALLOWED_MODELS: process.env.MI_VISION_ALLOWED_MODELS,
    }
    process.env.MI_VISION_PROVIDER = 'openai'
    process.env.MI_VISION_API_KEY = 'test-vision-key'
    process.env.MI_VISION_BASE_URL = `http://127.0.0.1:${port}/v1`
    process.env.MI_VISION_MODEL = 'qwen3.8-flash'
    process.env.MI_VISION_ALLOWED_MODELS = 'qwen3.8-flash'

    try {
      const tinyJpeg = (await sharp({
        create: { width: 8, height: 8, channels: 3, background: { r: 255, g: 255, b: 255 } },
      }).jpeg().toBuffer()).toString('base64')

      // 内存模拟 mi_local.vision_daily_usage 表
      const usageMap = new Map()
      const fakeDb = {
        async query(sql, params) {
          const [userId, day, limit] = params
          const key = `${userId}|${day}`
          if (/INSERT INTO mi_local\.vision_daily_usage/i.test(sql)) {
            const cur = usageMap.get(key) || 0
            if (cur >= limit) return { rows: [], rowCount: 0 }
            const next = cur + 1
            usageMap.set(key, next)
            return { rows: [{ used_count: next }], rowCount: 1 }
          }
          if (/UPDATE mi_local\.vision_daily_usage/i.test(sql)) {
            const cur = usageMap.get(key) || 0
            usageMap.set(key, Math.max(0, cur - 1))
            return { rows: [], rowCount: 1 }
          }
          if (/SELECT used_count FROM mi_local\.vision_daily_usage/i.test(sql)) {
            const cur = usageMap.get(key)
            return { rows: cur === undefined ? [] : [{ used_count: cur }], rowCount: cur === undefined ? 0 : 1 }
          }
          throw new Error('Unexpected SQL: ' + sql)
        },
      }

      const api = Fastify()
      registerVision(
        api,
        async (req) => {
          const uid = req.headers['x-test-user']
          if (typeof uid !== 'string' || !uid) return false
          req.user = { sub: uid }
          return true
        },
        fakeDb,
        15,
      )
      await api.ready()

      // 上游解析失败时退还额度
      upstreamFailNext = true
      const failedRes = await api.inject({
        method: 'POST',
        url: '/vision/recognize',
        headers: { 'x-test-user': 'wxu-user-a' },
        payload: { image: tinyJpeg },
      })
      assert.equal(failedRes.statusCode, 502)

      // 正常连刷 15 次全部成功
      for (let i = 1; i <= 15; i++) {
        const res = await api.inject({
          method: 'POST',
          url: '/vision/recognize',
          headers: { 'x-test-user': 'wxu-user-a' },
          payload: { image: tinyJpeg },
        })
        assert.equal(res.statusCode, 200, `call #${i} should succeed`)
        const body = res.json()
        assert.equal(body.ok, true)
        assert.equal(body.quota.usedToday, i)
        assert.equal(body.quota.remainingToday, 15 - i)
      }

      // 第 16 次返回 429 + 指定错误码与中文文案
      const blockedRes = await api.inject({
        method: 'POST',
        url: '/vision/recognize',
        headers: { 'x-test-user': 'wxu-user-a' },
        payload: { image: tinyJpeg },
      })
      assert.equal(blockedRes.statusCode, 429)
      const blockedBody = blockedRes.json()
      assert.equal(blockedBody.code, 'VISION_DAILY_QUOTA_EXCEEDED')
      assert.equal(blockedBody.message, '今日免费识图次数已用完，请明日再试或手动录入')

      // 另一用户不受影响
      const otherUserRes = await api.inject({
        method: 'POST',
        url: '/vision/recognize',
        headers: { 'x-test-user': 'wxu-user-b' },
        payload: { image: tinyJpeg },
      })
      assert.equal(otherUserRes.statusCode, 200)
      assert.equal(otherUserRes.json().quota.usedToday, 1)

      // /vision/status 返回正确配额计数
      const statusRes = await api.inject({
        method: 'GET',
        url: '/vision/status',
        headers: { 'x-test-user': 'wxu-user-a' },
      })
      assert.equal(statusRes.statusCode, 200)
      assert.equal(statusRes.json().dailyQuota, 15)
      assert.equal(statusRes.json().usedToday, 15)
      assert.equal(statusRes.json().remainingToday, 0)

      await api.close()

      // 配额为 0 表示不限
      const unlimitedApi = Fastify()
      registerVision(
        unlimitedApi,
        async (req) => {
          req.user = { sub: 'wxu-user-a' }
          return true
        },
        fakeDb,
        0,
      )
      await unlimitedApi.ready()
      const unlimRes = await unlimitedApi.inject({
        method: 'POST',
        url: '/vision/recognize',
        payload: { image: tinyJpeg },
      })
      assert.equal(unlimRes.statusCode, 200)
      assert.equal(unlimRes.json().quota.dailyQuota, 0)
      await unlimitedApi.close()
    } finally {
      upstreamServer.close()
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })

  // 5. GET /voice/summary 默认关闭与鉴权校验
  await check('voice_summary_default_off_and_auth', async () => {
    const { readVoiceConfig, registerVoice } = await import('../server/dist/voice.js')

    assert.equal(readVoiceConfig({}), null)
    assert.throws(() => readVoiceConfig({ MI_VOICE_API_KEY: 'x'.repeat(32) }), /both be set/)
    assert.throws(() => readVoiceConfig({ MI_VOICE_HOUSEHOLD_ID: '1' }), /both be set/)
    assert.throws(() => readVoiceConfig({ MI_VOICE_API_KEY: 'short', MI_VOICE_HOUSEHOLD_ID: '1' }), /at least 32/)
    assert.throws(() => readVoiceConfig({ MI_VOICE_API_KEY: 'x'.repeat(32), MI_VOICE_HOUSEHOLD_ID: '0' }), /positive integer/)

    // 默认未配置时不注册路由，返回 404
    const offApi = Fastify()
    registerVoice(offApi, { async query() { return { rows: [] } } }, null)
    await offApi.ready()
    const offRes = await offApi.inject({ method: 'GET', url: '/voice/summary' })
    assert.equal(offRes.statusCode, 404)
    await offApi.close()

    // 配置后校验 x-voice-key 并返回家庭摘要
    const secretKey = 'v'.repeat(40)
    const cfg = readVoiceConfig({ MI_VOICE_API_KEY: secretKey, MI_VOICE_HOUSEHOLD_ID: '42' })
    assert.equal(cfg.householdId, 42)

    const onApi = Fastify()
    let queriedHousehold = null
    registerVoice(
      onApi,
      {
        async query(sql, params) {
          assert.match(sql, /mi_local\.voice_household_summary\(\$1\)/)
          queriedHousehold = params[0]
          return {
            rows: [
              {
                item_id: '101',
                name: '纯牛奶',
                category: 'food',
                unit: '盒',
                total_quantity: '3',
                locations: ['冰箱冷藏'],
                earliest_expiry: '2026-12-25',
                expiry_status: 'soon',
              },
              {
                item_id: '102',
                name: '布洛芬',
                category: 'medicine',
                unit: '盒',
                total_quantity: '1',
                locations: ['医药箱'],
                earliest_expiry: '2026-12-01',
                expiry_status: 'expired',
              },
              {
                item_id: '103',
                name: '保温杯',
                category: 'daily',
                unit: '个',
                total_quantity: '2',
                locations: [],
                earliest_expiry: null,
                expiry_status: 'ok',
              },
            ],
          }
        },
      },
      cfg,
    )
    await onApi.ready()

    const noKeyRes = await onApi.inject({ method: 'GET', url: '/voice/summary' })
    assert.equal(noKeyRes.statusCode, 401)
    assert.equal(noKeyRes.json().code, 'VOICE_UNAUTHORIZED')

    const badKeyRes = await onApi.inject({
      method: 'GET',
      url: '/voice/summary',
      headers: { 'x-voice-key': 'w'.repeat(40) },
    })
    assert.equal(badKeyRes.statusCode, 401)

    const okRes = await onApi.inject({
      method: 'GET',
      url: '/voice/summary',
      headers: { 'x-voice-key': secretKey },
    })
    assert.equal(okRes.statusCode, 200)
    const body = okRes.json()
    assert.equal(body.ok, true)
    assert.equal(body.householdId, 42)
    assert.equal(queriedHousehold, '42')
    assert.deepEqual(body.counts, { total: 3, expired: 1, soon: 1, ok: 1 })
    assert.equal(body.items[0].name, '纯牛奶')
    assert.equal(body.items[2].earliestExpiry, null)
    await onApi.close()
  })

  // 6. 部署编排与打包脚本环境变量透传检查
  await check('deploy_and_package_env_wiring', () => {
    const compose = readFileSync(join(ROOT, 'compose.family-test.yaml'), 'utf8')
    const lib = readFileSync(join(ROOT, 'scripts/family-test-lib.sh'), 'utf8')
    const pkg = readFileSync(join(ROOT, 'scripts/package-server.mjs'), 'utf8')
    for (const key of ['MI_WECHAT_AUTO_REGISTER', 'MI_VISION_DAILY_QUOTA', 'MI_VOICE_API_KEY', 'MI_VOICE_HOUSEHOLD_ID']) {
      assert.ok(compose.includes(key), `compose.family-test.yaml must pass ${key}`)
      assert.ok(pkg.includes(key), `scripts/package-server.mjs must document ${key}`)
    }
    assert.ok(lib.includes('DAILY_QUOTA'), 'family-test-lib.sh must allow MI_VISION_DAILY_QUOTA')
    assert.ok(lib.includes('VOICE_(API_KEY|HOUSEHOLD_ID)'), 'family-test-lib.sh must allow MI_VOICE_*')
    assert.ok(lib.includes('MI_WECHAT_AUTO_REGISTER'), 'family-test-lib.sh must validate MI_WECHAT_AUTO_REGISTER')
  })

  console.log(`SUMMARY ${results.filter((r) => r.pass).length}/${results.length} PASS`)
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
