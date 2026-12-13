// 家庭试用版会话：仅微信登录，独立存储键，缓存绑定规范化 origin+AppID。
const SESSION_KEY = 'mi_family_session_v1'

function createFamilyAuth(wx, request, binding) {
  const listeners = new Set()
  const ok = data => ({ data, error: null })

  // 拒绝态（配置无效或环境未识别）：不读旧会话、不发任何请求、不写会话。
  if (!binding || !binding.appId || !binding.origin) {
    return {
      accessToken() { return undefined },
      async getSession() { return ok(null) },
      onAuthStateChange(fn) {
        listeners.add(fn)
        fn('INITIAL_SESSION', null)
        return () => listeners.delete(fn)
      },
      async signInWithWechat() {
        return { data: null, error: { code: 'FAMILY_CONFIG_REJECTED', message: '家庭试用配置未通过校验' } }
      },
      async signOut() {
        wx.removeStorageSync(SESSION_KEY)
        publish('SIGNED_OUT', null)
        return ok(null)
      },
    }
  }

  // 结构 + 有效期 + 绑定（origin/AppID）三重校验；绑定变化视为旧会话，不发旧 token。
  function validSession(saved) {
    if (!saved || typeof saved !== 'object') return null
    if (typeof saved.accessToken !== 'string' || !saved.accessToken) return null
    if (!saved.user || typeof saved.user.id !== 'string' || !saved.user.id) return null
    if (!Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) return null
    if (!saved.binding || saved.binding.appId !== binding.appId || saved.binding.origin !== binding.origin) return null
    return saved
  }

  function session() {
    return validSession(wx.getStorageSync(SESSION_KEY))
  }

  function publish(event, value) {
    for (const fn of listeners) fn(event, value)
  }

  let revision = 0, renewing = null, retryAfter = 0
  return {
    accessToken() {
      const saved = session()
      return saved && saved.accessToken
    },
    async getSession() {
      const current = session()
      if (!current && wx.getStorageSync(SESSION_KEY)) await this.signOut()
      if (current && current.expiresAt - Date.now() < 300000 && wx.login && Date.now() >= retryAfter) {
        if (!renewing) {
          const before = revision
          renewing = new Promise(resolve => wx.login({
            timeout: 8000, success: result => resolve(result.code), fail: () => resolve(null),
          })).then(async code => {
            if (before !== revision) return
            if (!code) { retryAfter = Date.now() + 60000; return }
            const result = await this.signInWithWechat(code, current.user.id)
            if (result.error) {
              retryAfter = Date.now() + 60000
              if (result.error.status === 403) await this.signOut()
            }
          }).catch(() => { retryAfter = Date.now() + 60000 }).finally(() => { renewing = null })
        }
        await renewing
        return ok(session())
      }
      return ok(current)
    },
    onAuthStateChange(fn) {
      listeners.add(fn)
      fn('INITIAL_SESSION', session())
      return () => listeners.delete(fn)
    },
    // 服务端契约只接受 { code }；code 单次有效，过期/重复由服务端 401 拒绝。
    async signInWithWechat(code, expectedUser) {
      const attempt = ++revision
      const result = await request('POST', '/auth/wechat', { code })
      if (attempt !== revision) return ok(null)
      const data = result.data
      const wellFormed = !result.error && data && typeof data === 'object'
        && data.user && typeof data.user.id === 'string' && data.user.id
        && typeof data.accessToken === 'string' && data.accessToken
        && Number.isFinite(data.expiresAt) && data.expiresAt > Date.now()
      if (!wellFormed) {
        if (result.error) return result
        return { data: null, error: { code: 'INVALID_LOGIN_RESPONSE', message: '微信登录失败，请重试' } }
      }
      if (expectedUser && expectedUser !== data.user.id) {
        return { data: null, error: { status: 403, code: 'ACCOUNT_CHANGED', message: '微信账号已变化，请重新登录' } }
      }
      const saved = {
        user: data.user,
        accessToken: data.accessToken,
        expiresAt: data.expiresAt,
        binding: { appId: binding.appId, origin: binding.origin },
      }
      wx.setStorageSync(SESSION_KEY, saved)
      publish(expectedUser ? 'TOKEN_REFRESHED' : 'SIGNED_IN', saved)
      return { data: saved, error: null }
    },
    async signOut() {
      revision += 1
      const previous = session()
      wx.removeStorageSync(SESSION_KEY)
      publish('SIGNED_OUT', null)
      if (previous) {
        try {
          const res = await request('POST', '/auth/logout', {}, previous.accessToken)
          if (res.error && res.error.status !== 401) return { ...ok(null), localOnly: true }
        } catch (_) { return { ...ok(null), localOnly: true } }
      }
      return ok(null)
    },
  }
}

module.exports = { createFamilyAuth, FAMILY_SESSION_KEY: SESSION_KEY }
