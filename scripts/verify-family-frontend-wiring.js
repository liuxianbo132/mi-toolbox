// 家庭试用版前端接线验证（终审返修口径）：注入 wx 夹具 + 本机契约替身（仅测试进程）。
// 覆盖：严格 origin 校验、门控拒绝（零网络/零旧会话）、绑定缓存、响应结构/有效期、取消/失败、会话隔离。
const http = require('node:http')
const crypto = require('node:crypto')
const path = require('node:path')
const { readFileSync, mkdirSync } = require('node:fs')

const ROOT = path.resolve(__dirname, '..')
const results = []
function check(name, pass, detail) {
  results.push({ name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} :: ${detail}`)
}

const FAMILY_APPID = 'wxfa4e5e5e00000001'
const NORMAL_DEV_APPID = 'wx4703afcc8d89627f'
const CONTRACT_PORT = 45540
const BASE = `http://127.0.0.1:${CONTRACT_PORT}`
const HTTPS_ORIGIN = 'https://family-trial.example'

// ---------- 契约替身：已验收服务端契约（仅测试进程） ----------
const seenRequests = []
const contract = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => { body += c })
  req.on('end', () => {
    let payload = {}
    try { payload = JSON.parse(body || '{}') } catch { payload = {} }
    seenRequests.push({ method: req.method, url: req.url, keys: Object.keys(payload).sort(), code: payload.code, auth: req.headers.authorization || null })
    const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)) }
    if (req.url !== '/auth/wechat') return send(404, { code: 'UNKNOWN_RESOURCE', message: '接口不存在' })
    const code = payload.code
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(code)) {
      return send(400, { code: 'INVALID_CODE', message: '微信登录失败，请重试' })
    }
    if (code.startsWith('expired')) return send(401, { code: 'CODE_INVALID', message: '微信登录失败，请重试' })
    if (code.startsWith('unknown-openid')) return send(403, { code: 'IDENTITY_NOT_ALLOWED', message: '微信身份未获授权' })
    if (code === 'ratelimited') return send(429, { code: 'CODE_RATE_LIMITED', message: '微信登录失败，请重试' })
    if (code.startsWith('malformed-ok')) return send(200, { user: {}, accessToken: '', note: '结构不完整' })
    if (code.startsWith('ok')) {
      return send(200, {
        user: { id: 'wx-fam-1', name: '家庭成员甲' },
        accessToken: 'fam-token-' + crypto.randomBytes(8).toString('hex'),
        expiresAt: Date.now() + 3600_000,
      })
    }
    return send(502, { code: 'UPSTREAM_UNAVAILABLE', message: '微信登录暂时不可用，请重试' })
  })
})

// ---------- 模块加载辅助 ----------
const REL = ['utils/family-trial-config.js', 'utils/backend-environment.js', 'utils/cloud.js',
  'utils/family-api-client.js', 'utils/family-auth.js', 'utils/local-api-client.js', 'utils/local-auth.js', 'app.js']
function clearModules() {
  for (const rel of REL) delete require.cache[require.resolve(path.join(ROOT, rel))]
}
function injectConfig(configResult) {
  const configPath = require.resolve(path.join(ROOT, 'utils/family-trial-config.js'))
  require.cache[configPath] = {
    id: configPath, filename: configPath, loaded: true,
    exports: { getFamilyTrialConfig: () => configResult },
  }
}
function loadBackendEnvironment(configResult) {
  clearModules()
  injectConfig(configResult)
  return require(path.join(ROOT, 'utils/backend-environment.js')).backendEnvironment
}
const devtoolsWx = (appId, envVersion, extra = {}) => ({
  getAccountInfoSync: () => ({ miniProgram: { appId, envVersion } }),
  getDeviceInfo: () => ({ platform: 'devtools' }),
  ...extra,
})
function makeWxFixture({ storage, loginMode = 'ok', codeFactory, appId = FAMILY_APPID, envVersion = 'trial' }) {
  const requests = []
  let loginCalled = 0
  return {
    storage, requests,
    state: { get loginCalled() { return loginCalled } },
    wx: {
      getAccountInfoSync: () => ({ miniProgram: { appId, envVersion } }),
      getDeviceInfo: () => ({ platform: 'devtools' }),
      getStorageSync: k => storage.get(k),
      setStorageSync: (k, v) => storage.set(k, v),
      removeStorageSync: k => storage.delete(k),
      login({ success, fail }) {
        loginCalled += 1
        if (loginMode === 'fail') return fail({ errMsg: 'login:fail:cancel' })
        return success({ code: codeFactory() })
      },
      request({ method, url, data, header, success, fail }) {
        requests.push({ method, url, data, header })
        fetch(url, { method, headers: header || {}, body: data === undefined ? undefined : JSON.stringify(data) })
          .then(async r => {
            const text = await r.text()
            let parsed = text
            try { parsed = JSON.parse(text) } catch { /* raw */ }
            success({ statusCode: r.status, data: parsed })
          })
          .catch(e => fail({ errMsg: e.message }))
      },
    },
  }
}

;(async () => {
  await new Promise(resolve => contract.listen(CONTRACT_PORT, '127.0.0.1', resolve))

  // ---------- 1. 严格 origin 校验（真实 validateFamilyConfig，不经替身） ----------
  const { validateFamilyConfig } = require(path.join(ROOT, 'utils/family-trial-config.js'))
  check('origin_https_default_ok', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'https://family-trial.example' }).apiBaseUrl === 'https://family-trial.example', 'normalized')
  check('origin_https_443_normalized', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'https://family-trial.example:443' }).apiBaseUrl === 'https://family-trial.example', '443 → default')
  check('origin_https_abnormal_port_rejected', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'https://family-trial.example:8443' }).invalid === true, '8443 rejected')
  check('origin_loopback_http_ok', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: BASE }).apiBaseUrl === BASE, 'loopback with explicit port')
  check('origin_loopback_http_no_port_rejected', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'http://127.0.0.1' }).invalid === true, 'explicit port required')
  check('origin_http_port80_rejected', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'http://127.0.0.1:80' }).invalid === true, 'port 80 rejected')
  check('origin_nonloopback_http_rejected', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'http://192.168.5.9:45540' }).invalid === true, 'non-loopback http rejected')
  check('origin_credentials_rejected', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'https://user:pass@family-trial.example' }).invalid === true, 'credentials rejected')
  check('origin_path_rejected', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'https://family-trial.example/api' }).invalid === true, 'path rejected')
  check('origin_query_rejected', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'https://family-trial.example?x=1' }).invalid === true, 'query rejected')
  check('origin_fragment_rejected', validateFamilyConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: 'https://family-trial.example#f' }).invalid === true, 'fragment rejected')
  check('origin_bad_appid_rejected', validateFamilyConfig({ enabled: true, appId: 'bad-appid', apiBaseUrl: HTTPS_ORIGIN }).invalid === true, 'appid format enforced')

  // ---------- 2. 门控：显式启用家庭构建（拒绝零网络/零旧会话的前提是 baseUrl='' + 拒绝态会话） ----------
  const rejected = (configResult, wx) => loadBackendEnvironment(configResult)(wx)
  const inv = rejected({ enabled: true, invalid: true }, devtoolsWx(FAMILY_APPID, 'trial'))
  check('invalid_config_rejected', inv.rejected === 'FAMILY_CONFIG_INVALID' && inv.baseUrl === '', `rejected=${inv.rejected}`)
  const appIdDiff = rejected({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: HTTPS_ORIGIN }, devtoolsWx(NORMAL_DEV_APPID, 'develop'))
  check('appid_mismatch_rejected', appIdDiff.rejected === 'FAMILY_ENV_UNRECOGNIZED' && appIdDiff.baseUrl === '', `rejected=${appIdDiff.rejected}`)
  const noAccount = rejected({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: HTTPS_ORIGIN }, {})
  check('missing_account_rejected', noAccount.rejected === 'FAMILY_ENV_UNRECOGNIZED', `rejected=${noAccount.rejected}`)
  const trialHttp = rejected({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: BASE }, devtoolsWx(FAMILY_APPID, 'trial'))
  check('family_trial_http_rejected', trialHttp.rejected === 'FAMILY_ENV_UNRECOGNIZED', 'trial requires https')
  const noDevice = rejected({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: BASE }, { getAccountInfoSync: () => ({ miniProgram: { appId: FAMILY_APPID, envVersion: 'develop' } }) })
  check('family_develop_needs_devtools', noDevice.rejected === 'FAMILY_ENV_UNRECOGNIZED', 'develop requires devtools')
  const releaseHttps = rejected({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: HTTPS_ORIGIN }, devtoolsWx(FAMILY_APPID, 'release'))
  check('family_release_https_selected', releaseHttps.provider === 'family' && releaseHttps.binding?.origin === HTTPS_ORIGIN &&
    releaseHttps.binding?.appId === FAMILY_APPID, `binding=${JSON.stringify(releaseHttps.binding)}`)
  const releaseHttp = rejected({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: BASE }, devtoolsWx(FAMILY_APPID, 'release'))
  check('family_release_http_rejected', releaseHttp.rejected === 'FAMILY_ENV_UNRECOGNIZED', 'release requires https')
  const releaseAppIdDiff = rejected({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: HTTPS_ORIGIN }, devtoolsWx(NORMAL_DEV_APPID, 'release'))
  check('family_release_appid_mismatch_rejected', releaseAppIdDiff.rejected === 'FAMILY_ENV_UNRECOGNIZED', `rejected=${releaseAppIdDiff.rejected}`)
  const trialHttps = rejected({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: HTTPS_ORIGIN }, devtoolsWx(FAMILY_APPID, 'trial'))
  check('family_trial_https_selected', trialHttps.provider === 'family' && trialHttps.binding?.origin === HTTPS_ORIGIN &&
    trialHttps.binding?.appId === FAMILY_APPID, `binding=${JSON.stringify(trialHttps.binding)}`)
  const developLoop = rejected({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: BASE }, devtoolsWx(FAMILY_APPID, 'develop'))
  check('family_develop_loopback_selected', developLoop.provider === 'family' && developLoop.binding?.origin === BASE, `origin=${developLoop.binding?.origin}`)

  // ---------- 3. 默认禁用普通构建：原行为 ----------
  const offNormalDev = rejected({ enabled: false }, devtoolsWx(NORMAL_DEV_APPID, 'develop'))
  check('disabled_normal_develop_unchanged', offNormalDev.provider === 'local' && offNormalDev.baseUrl === 'http://127.0.0.1:3000' && !offNormalDev.family,
    `provider=${offNormalDev.provider}`)
  const offTrial = rejected({ enabled: false }, devtoolsWx(NORMAL_DEV_APPID, 'trial'))
  const offRelease = rejected({ enabled: false }, devtoolsWx(NORMAL_DEV_APPID, 'release'))
  const offOther = rejected({ enabled: false }, devtoolsWx('wxaaaaaaaaaaaaaaaa', 'release'))
  const offFamilyAppid = rejected({ enabled: false }, devtoolsWx(FAMILY_APPID, 'trial'))
  check('disabled_trial_release_unchanged', offTrial.provider === 'local' && offTrial.baseUrl === '' &&
    offRelease.provider === 'local' && offRelease.baseUrl === '', 'baseline local-empty behavior')
  check('disabled_unconfigured_no_old_cloud', offOther.rejected === 'FAMILY_CONFIG_INVALID' && offFamilyAppid.rejected === 'FAMILY_CONFIG_INVALID',
    `other=${offOther.provider} familyAppid=${offFamilyAppid.provider}`)
  const legacy = require('../utils/backend-environment').backendEnvironment
  check('explicit_legacy_rollback', legacy(devtoolsWx(FAMILY_APPID, 'trial'),true).provider === 'workbuddy', 'explicit only')

  // ---------- 4. 发布路径纯净 ----------
  const releaseSources = ['utils/backend-environment.js', 'utils/cloud.js', 'utils/family-trial-config.js',
    'utils/family-auth.js', 'utils/family-api-client.js'].map(rel => readFileSync(path.join(ROOT, rel), 'utf8'))
  check('no_staging_marker_in_release_path', releaseSources.every(s => !s.includes('__miStagingVerify') && !s.includes('mock-wechat') && !s.includes('wxstaginglocalsim')), 'no marker/mock strings')
  check('family_config_has_no_runtime_switch', !releaseSources[2].includes('process.env') && !releaseSources[2].includes('__mi'), 'no env/test hook in config')

  // ---------- 5. 真实前端入口 + 会话绑定缓存 ----------
  const storage = new Map()
  let codeSeq = 0
  const fixture = makeWxFixture({ storage, codeFactory: () => `ok-${Date.now()}-${++codeSeq}`, envVersion: 'develop' })
  clearModules()
  injectConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: BASE })
  global.wx = fixture.wx
  global.App = obj => { global.capturedApp = obj }
  delete global.capturedApp
  require(path.join(ROOT, 'app.js'))
  const { cloud } = require(path.join(ROOT, 'utils/cloud.js'))
  check('family_client_selected', typeof cloud.auth.signInWithWechat === 'function' && typeof cloud.auth.signInDevelopment !== 'function',
    `wechat=${typeof cloud.auth.signInWithWechat} dev=${typeof cloud.auth.signInDevelopment}`)

  global.capturedApp.onLaunch()
  const loginResult = await global.capturedApp.loginWithWechat()
  const authReqs = seenRequests.filter(r => r.url === '/auth/wechat')
  check('wx_login_called', fixture.state.loginCalled === 1, `count=${fixture.state.loginCalled}`)
  check('auth_wechat_once_code_only_no_auth_header', authReqs.length === 1 && authReqs[0].keys.length === 1 &&
    authReqs[0].keys[0] === 'code' && authReqs[0].auth === null, `keys=${JSON.stringify(authReqs[0]?.keys)}`)
  check('mock_login_success', loginResult.data?.user?.id === 'wx-fam-1', `id=${loginResult.data?.user?.id}`)
  const cached = storage.get('mi_family_session_v1')
  check('family_session_bound', !!cached && cached.binding?.origin === BASE && cached.binding?.appId === FAMILY_APPID,
    `binding=${JSON.stringify(cached?.binding)}`)
  check('dev_session_not_used', !storage.get('mi_local_session_v1') && !storage.get('mi_staging_local_session_v1'), 'dev/staging keys absent')
  check('session_readback', (await cloud.auth.getSession()).data?.user?.id === 'wx-fam-1', 'getSession ok')

  // 服务端响应结构校验：200 但结构不完整 → 不缓存、报错
  storage.clear()
  const malformed = await cloud.auth.signInWithWechat('malformed-ok-1')
  check('malformed_success_not_cached', malformed.error?.code === 'INVALID_LOGIN_RESPONSE' &&
    !storage.get('mi_family_session_v1'), `error=${malformed.error?.code} cached=${!!storage.get('mi_family_session_v1')}`)

  // 缓存有效期：过期会话读回为空且被清除
  storage.set('mi_family_session_v1', {
    user: { id: 'wx-fam-1', name: '家庭成员甲' }, accessToken: 'old-token',
    expiresAt: Date.now() - 1000, binding: { appId: FAMILY_APPID, origin: BASE },
  })
  const expiredView = await cloud.auth.getSession()
  check('expired_session_cleared', expiredView.data === null && !storage.get('mi_family_session_v1'),
    `data=${expiredView.data} cleared=${!storage.get('mi_family_session_v1')}`)

  // 绑定变化（origin/AppID）：旧 token 不发送，陈旧条目清除，重新登录绑定新 origin
  const rebindStorage = new Map()
  rebindStorage.set('mi_family_session_v1', {
    user: { id: 'wx-fam-1', name: '家庭成员甲' }, accessToken: 'stale-token',
    expiresAt: Date.now() + 3600_000, binding: { appId: FAMILY_APPID, origin: HTTPS_ORIGIN },
  })
  const { createFamilyAuth } = require(path.join(ROOT, 'utils/family-auth.js'))
  const wxLike = { getStorageSync: k => rebindStorage.get(k), setStorageSync: (k, v) => rebindStorage.set(k, v), removeStorageSync: k => rebindStorage.delete(k) }
  const reboundAuth = createFamilyAuth(wxLike, async (method, p, data) => {
    const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    return { data: await r.json(), error: r.status >= 400 ? { status: r.status } : null }
  }, { appId: 'wxotherapp00000001', origin: 'https://family-b.example' })
  check('rebound_appid_no_old_token', !reboundAuth.accessToken() && (await reboundAuth.getSession()).data === null,
    'binding change → no token')
  check('rebound_session_cleared', !rebindStorage.get('mi_family_session_v1'), 'stale entry cleared on getSession')
  const reboundLogin = await reboundAuth.signInWithWechat('ok-rebind')
  const reboundReq = seenRequests.filter(r => r.url === '/auth/wechat').slice(-1)[0]
  check('rebound_login_success_no_stale_token', reboundLogin.data?.user?.id === 'wx-fam-1' && reboundReq.auth === null,
    `auth=${reboundReq.auth} id=${reboundLogin.data?.user?.id}`)
  const reboundCached = rebindStorage.get('mi_family_session_v1')
  check('rebound_session_rebound_to_new_binding', reboundCached.binding?.appId === 'wxotherapp00000001' &&
    reboundCached.binding?.origin === 'https://family-b.example', `binding=${JSON.stringify(reboundCached?.binding)}`)

  // ---------- 6. 拒绝态：零网络请求、零旧会话读取 ----------
  const rejectStorage = new Map()
  rejectStorage.reads = 0
  rejectStorage.set('mi_family_session_v1', { user: { id: 'old' }, accessToken: 'old', expiresAt: Date.now() + 3600_000, binding: { appId: FAMILY_APPID, origin: HTTPS_ORIGIN } })
  const countingWx = {
    getAccountInfoSync: () => ({ miniProgram: { appId: NORMAL_DEV_APPID, envVersion: 'release' } }),
    getDeviceInfo: () => ({ platform: 'devtools' }),
    getStorageSync: k => { if (k === 'mi_family_session_v1') rejectStorage.reads += 1; return rejectStorage.get(k) },
    setStorageSync: (k, v) => rejectStorage.set(k, v),
    removeStorageSync: k => rejectStorage.delete(k),
    login({ fail }) { return fail({ errMsg: 'login:fail:cancel' }) },
    request() { throw new Error('network must not be touched in rejected state') },
  }
  clearModules()
  injectConfig({ enabled: true, appId: FAMILY_APPID, apiBaseUrl: HTTPS_ORIGIN })
  global.wx = countingWx
  const rejectCloud = require(path.join(ROOT, 'utils/cloud.js')).cloud
  const before = rejectStorage.reads
  const rejectSession = await rejectCloud.auth.getSession()
  const rejectLogin = await rejectCloud.auth.signInWithWechat('ok-x')
  check('rejected_zero_old_session_reads', rejectStorage.reads === before && rejectSession.data === null,
    `reads=${rejectStorage.reads} (before ${before})`)
  check('rejected_zero_network', rejectLogin.error?.code === 'FAMILY_CONFIG_REJECTED' &&
    !seenRequests.some(r => r.url === '/auth/wechat' && r.code === 'ok-x'), 'no /auth/wechat request in rejected state')

  // ---------- 7. 取消 / 失败路径（保留） ----------
  const cancelFixture = makeWxFixture({ storage: new Map(), loginMode: 'fail', codeFactory: () => 'ok-x' })
  global.wx = cancelFixture.wx
  const cancelResult = await global.capturedApp.loginWithWechat()
  check('wx_login_cancel_handled', cancelResult.error?.message === '微信登录失败，请重试' && cancelFixture.requests.length === 0,
    `error=${cancelResult.error?.message}`)
  for (const [code, status, message] of [['expired-1', 401, '微信登录失败，请重试'], ['unknown-openid-1', 403, '微信身份未获授权'], ['bad code!', 400, '微信登录失败，请重试']]) {
    storage.clear()
    const result = await cloud.auth.signInWithWechat(code)
    check(`reject_${status}_handled`, result.error?.status === status && result.error?.message === message && !storage.get('mi_family_session_v1'),
      `status=${result.error?.status} message=${result.error?.message}`)
  }
  const rateLimited = await cloud.auth.signInWithWechat('ratelimited')
  check('reject_429_handled', rateLimited.error?.status === 429, `status=${rateLimited.error?.status}`)

  // ---------- 8. 会话隔离 ----------
  const { createLocalAuth } = require(path.join(ROOT, 'utils/local-auth.js'))
  const isoStorage = new Map()
  isoStorage.set('mi_family_session_v1', { user: { id: 'wx-fam-1' }, accessToken: 'fam', expiresAt: Date.now() + 3600_000, binding: { appId: FAMILY_APPID, origin: HTTPS_ORIGIN } })
  const localAuth = createLocalAuth(
    { getStorageSync: k => isoStorage.get(k), setStorageSync: (k, v) => isoStorage.set(k, v), removeStorageSync: k => isoStorage.delete(k) },
    async () => ({ data: null, error: { message: 'unused' } }))
  check('dev_auth_cannot_read_family_session', (await localAuth.getSession()).data === null, 'dev sees null')
  const famSignOut = new Map()
  famSignOut.set('mi_family_session_v1', { x: 1 })
  famSignOut.set('mi_local_session_v1', { x: 1 })
  const famOnlyWx = { getStorageSync: k => famSignOut.get(k), setStorageSync: (k, v) => famSignOut.set(k, v), removeStorageSync: k => famSignOut.delete(k) }
  await createFamilyAuth(famOnlyWx, async () => ({ data: null, error: null }), { appId: FAMILY_APPID, origin: HTTPS_ORIGIN }).signOut()
  check('family_signout_scoped', !famSignOut.get('mi_family_session_v1') && !!famSignOut.get('mi_local_session_v1'), 'only family key cleared')

  contract.close()
  const snapshot = {
    generated_at: new Date().toISOString(),
    scope: 'injected wx fixture + local contract server (test process only); family backend contract per accepted item 62',
    contract_base: BASE,
    summary: { total: results.length, passed: results.filter(r => r.pass).length },
    results,
  }
  mkdirSync(path.join(ROOT, 'reports/family-wechat-frontend'), { recursive: true })
  require('node:fs').writeFileSync(
    path.join(ROOT, 'reports/family-wechat-frontend/verify.json'),
    JSON.stringify(snapshot, null, 2) + '\n',
  )
  console.log(`SUMMARY ${snapshot.summary.passed}/${snapshot.summary.total} PASS`)
  process.exitCode = results.every(r => r.pass) ? 0 : 1
})().catch(e => { console.error('HARNESS ERROR', e); process.exitCode = 1 })
