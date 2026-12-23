const OFFICIAL_JSCODE2SESSION = 'https://api.weixin.qq.com/sns/jscode2session'

/** @param {NodeJS.ProcessEnv} env */
export function readWechatConfig(env) {
  const flag = env.MI_WECHAT_LOGIN_ENABLED
  if (!flag || flag === '0') return null
  if (flag !== '1') throw new Error('Invalid MI_WECHAT_LOGIN_ENABLED')
  if (env.MI_WECHAT_VERIFY_SUBSTITUTE || env.MI_ENABLE_DEV_LOGIN === '1') {
    throw new Error('WeChat login cannot be enabled with verification or development login flags')
  }

  const appId = env.MI_WECHAT_APP_ID ?? ''
  const appSecret = env.MI_WECHAT_APP_SECRET ?? ''
  const identityKey = env.MI_WECHAT_IDENTITY_HMAC_KEY ?? ''
  if (!/^wx[0-9a-f]{16}$/i.test(appId)) throw new Error('Invalid MI_WECHAT_APP_ID')
  if (!/^[0-9a-f]{32}$/i.test(appSecret)) throw new Error('Invalid MI_WECHAT_APP_SECRET')
  if (!/^[0-9a-f]{64}$/i.test(identityKey)) throw new Error('Invalid MI_WECHAT_IDENTITY_HMAC_KEY')

  const timeout = env.MI_WECHAT_TIMEOUT_MS || '1500'
  const timeoutMs = Number(timeout)
  if (!/^\d+$/.test(timeout) || timeoutMs < 100 || timeoutMs > 10_000) {
    throw new Error('Invalid MI_WECHAT_TIMEOUT_MS')
  }

  const autoRegisterRaw = env.MI_WECHAT_AUTO_REGISTER === undefined || env.MI_WECHAT_AUTO_REGISTER === ''
    ? '0'
    : env.MI_WECHAT_AUTO_REGISTER
  if (autoRegisterRaw !== '0' && autoRegisterRaw !== '1') {
    throw new Error('Invalid MI_WECHAT_AUTO_REGISTER')
  }
  const autoRegister = autoRegisterRaw === '1'

  let databaseUrl
  try {
    databaseUrl = new URL(env.MI_WECHAT_DB_URL ?? '')
  } catch {
    throw new Error('Invalid MI_WECHAT_DB_URL')
  }
  if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)
    || databaseUrl.username !== 'mi_local_wechat' || !/^[0-9a-f]{64}$/.test(databaseUrl.password)
    || !databaseUrl.hostname || !/^\/[^/]+$/.test(databaseUrl.pathname)
    || databaseUrl.searchParams.has('user') || databaseUrl.searchParams.has('password')) {
    throw new Error('Invalid MI_WECHAT_DB_URL')
  }
  return { appId, appSecret, identityKey: Buffer.from(identityKey, 'hex'), timeoutMs, autoRegister, databaseUrl: databaseUrl.href }
}

/**
 * @param {{appId: string, appSecret: string, timeoutMs: number}} config
 * @param {unknown} code
 * @returns {Promise<{status: 200, openid: string} | {status: 400 | 401 | 429 | 502, code: string}>}
 */
export async function exchangeWechatCode(config, code) {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(code)) {
    return { status: 400, code: 'INVALID_CODE' }
  }

  const url = new URL(OFFICIAL_JSCODE2SESSION)
  url.search = new URLSearchParams({
    appid: config.appId, secret: config.appSecret, js_code: code, grant_type: 'authorization_code',
  }).toString()
  const unavailable = { status: /** @type {const} */ (502), code: 'UPSTREAM_UNAVAILABLE' }
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(config.timeoutMs) })
    if (!response.ok) return unavailable
    const body = await response.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return unavailable
    if (body.errcode !== undefined && body.errcode !== 0) {
      if (body.errcode === 40029 || body.errcode === 40163) return { status: 401, code: 'CODE_INVALID' }
      if (body.errcode === 45011) return { status: 429, code: 'CODE_RATE_LIMITED' }
      return unavailable
    }
    if (typeof body.openid !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(body.openid)) return unavailable
    return { status: 200, openid: body.openid }
  } catch {
    // Fetch and JSON errors can carry the request URL or the upstream response.
    return unavailable
  }
}
