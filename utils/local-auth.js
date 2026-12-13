const SESSION_KEY = 'mi_local_session_v1'

function createLocalAuth(wx, request, staging = false, origin = '') {
  const storageKey = (staging ? 'mi_staging_local_session_v1' : SESSION_KEY) + (origin ? ':' + origin : '')
  const listeners = new Set()
  const ok = data => ({ data, error: null })

  function session() {
    const saved = wx.getStorageSync(storageKey)
    return saved && saved.accessToken && saved.user && saved.expiresAt > Date.now() ? saved : null
  }

  function publish(event, value) {
    for (const fn of listeners) fn(event, value)
  }

  let revision = 0
  async function signIn(path, body) {
    const attempt = ++revision
    const result = await request('POST', path, body)
    if (attempt !== revision) return ok(null)
    if (!result.error && result.data && result.data.user && result.data.accessToken) {
      wx.setStorageSync(storageKey, result.data)
      publish('SIGNED_IN', result.data)
    }
    return result
  }
  return {
    accessToken() {
      const saved = session()
      return saved && saved.accessToken
    },
    async getSession() {
      const current = session()
      if (!current && wx.getStorageSync(storageKey)) await this.signOut()
      return ok(current)
    },
    onAuthStateChange(fn) {
      listeners.add(fn)
      fn('INITIAL_SESSION', session())
      return () => listeners.delete(fn)
    },
    ...(staging
      ? { signInWithWechat: (code, appid) => signIn('/auth/wechat', { code, appid }) }
      : { signInDevelopment: (account = 'a') => signIn('/auth/development', { account }) }),
    async signOut() {
      revision += 1
      wx.removeStorageSync(storageKey)
      publish('SIGNED_OUT', null)
      return ok(null)
    },
  }
}

module.exports = { createLocalAuth }
