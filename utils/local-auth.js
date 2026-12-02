const SESSION_KEY = 'mi_local_session_v1'

function createLocalAuth(wx, request) {
  const listeners = new Set()
  const ok = data => ({ data, error: null })

  function session() {
    const saved = wx.getStorageSync(SESSION_KEY)
    return saved && saved.accessToken && saved.user && saved.expiresAt > Date.now() ? saved : null
  }

  function publish(event, value) {
    for (const fn of listeners) fn(event, value)
  }

  let revision = 0
  return {
    accessToken() {
      const saved = session()
      return saved && saved.accessToken
    },
    async getSession() {
      const current = session()
      if (!current && wx.getStorageSync(SESSION_KEY)) await this.signOut()
      return ok(current)
    },
    onAuthStateChange(fn) {
      listeners.add(fn)
      fn('INITIAL_SESSION', session())
      return () => listeners.delete(fn)
    },
    async signInDevelopment(account = 'a') {
      const attempt = ++revision
      const result = await request('POST', '/auth/development', { account })
      if (attempt !== revision) return ok(null)
      if (!result.error && result.data && result.data.user && result.data.accessToken) {
        wx.setStorageSync(SESSION_KEY, result.data)
        publish('SIGNED_IN', result.data)
      }
      return result
    },
    async signOut() {
      revision += 1
      wx.removeStorageSync(SESSION_KEY)
      publish('SIGNED_OUT', null)
      return ok(null)
    },
  }
}

module.exports = { createLocalAuth }
