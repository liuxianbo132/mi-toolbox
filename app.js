const { cloud } = require('./utils/cloud')
const theme = require('./utils/theme')
const careMode = require('./utils/care-mode')

App({
  sessionPromise: null,
  sessionVersion: 0,
  storedUserId: '',
  nicknameUserId: '',
  globalData: {
    largeText: careMode.readStoredCareMode(),
    careMode: careMode.readMode(),
    careModeAutoDetected: false,
    myNickname: '',
    themeMode: 'system',
    theme: 'light',
  },

  onLaunch() {
    this.initCareMode()
    this.initTheme()
    cloud.auth.onAuthStateChange((event, session) => {
      const uid = session && session.user && session.user.id
      this.storedUserId = uid || ''
      if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') this.resetSession()
    })
    this.watchForUpdates()
  },

  onShow() {
    if (this.getCareMode() === 'system') this.initCareMode()
  },

  watchForUpdates() {
    if (typeof wx.getUpdateManager !== 'function') return
    const updateManager = wx.getUpdateManager()
    updateManager.onUpdateReady(() => {
      wx.showModal({
        title: '小咪有新版本',
        content: '重启会关闭当前页面。请先保存正在填写的内容。',
        confirmText: '立即重启',
        cancelText: '稍后',
        success: ({ confirm }) => {
          if (confirm) updateManager.applyUpdate()
        },
      })
    })
    updateManager.onUpdateFailed(() => {
      wx.showToast({ title: '更新下载失败，请稍后重新打开小程序', icon: 'none' })
    })
  },

  // 启动即恢复上次选择：system 按当前系统外观解析，light/dark 直接沿用存储值。
  initTheme() {
    const mode = theme.readMode()
    this.globalData.themeMode = mode
    this.globalData.theme = theme.resolveTheme(mode, theme.systemTheme())
    if (typeof wx.onThemeChange !== 'function') return
    wx.onThemeChange(({ theme: system }) => {
      if (this.globalData.themeMode === 'system') {
        this.applyResolvedTheme(theme.resolveTheme('system', system))
        return
      }
      // 手动模式：系统变色后微信可能按 theme.json 重刷原生导航栏，
      // 这里把用户的手动选择重新压回去（下一帧再补一次，覆盖框架自身的重绘）。
      this.applyCurrentPage()
      if (typeof setTimeout === 'function') setTimeout(() => this.applyCurrentPage(), 80)
    })
  },

  getThemeMode() {
    return this.globalData.themeMode
  },

  getTheme() {
    return this.globalData.theme
  },

  // 设置页选中即写存储并立即应用到当前页面、原生导航栏和底部 tab。
  setThemeMode(mode) {
    const normalized = theme.writeMode(mode)
    this.globalData.themeMode = normalized
    this.applyResolvedTheme(theme.resolveTheme(normalized, theme.systemTheme()))
    return normalized
  },

  applyResolvedTheme(resolved) {
    if (resolved !== 'light' && resolved !== 'dark') return
    this.globalData.theme = resolved
    this.applyCurrentPage()
  },

  // 只刷新当前可见页：其它页面在各自 onShow 重新取值，避免一次性重绘所有页面。
  applyCurrentPage() {
    let pages = []
    try {
      pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
    } catch (error) {
      pages = []
    }
    const current = pages[pages.length - 1]
    const resolved = this.globalData.theme
    if (current) {
      theme.applyPage(current)
      return
    }
    if (typeof wx.setBackgroundColor === 'function') {
      wx.setBackgroundColor({
        backgroundColor: theme.palette(resolved).backgroundColor,
        backgroundColorTop: theme.palette(resolved).backgroundColor,
        backgroundColorBottom: theme.palette(resolved).backgroundColor,
        fail() {},
      })
    }
  },

  initCareMode() {
    const resolved = careMode.resolveInitialCareMode()
    this.globalData.careMode = resolved.mode
    this.globalData.largeText = resolved.enabled
    this.globalData.careModeAutoDetected = resolved.autoDetected
  },

  getCareMode() {
    return this.globalData.careMode || careMode.readMode()
  },

  setCareMode(mode) {
    const resolved = careMode.writeMode(mode)
    this.globalData.careMode = resolved.mode
    this.globalData.largeText = resolved.enabled
    this.globalData.careModeAutoDetected = resolved.autoDetected
    return resolved
  },

  setLargeText(enabled) {
    const resolved = this.setCareMode(enabled ? 'on' : 'off')
    return resolved.enabled
  },

  ensureSession() {
    if (!this.sessionPromise) {
      const version = this.sessionVersion
      const request = Promise.resolve()
        .then(() => cloud.auth.getSession())
        .then((res) => {
          if (version !== this.sessionVersion) return this.ensureSession()
          if (res && res.error) return { data: null, error: res.error }
          const session = res && res.data
          const uid = session && session.user && session.user.id
          if (uid) {
            this.storedUserId = uid
            if (this.nicknameUserId !== uid) this.loadMyNickname(uid, version)
            return { data: session, error: null }
          }
          // The SDK returns null on transient refresh failure while keeping credentials.
          if (!res || session || this.storedUserId) {
            return { data: null, error: { code: 'SESSION_UNAVAILABLE', message: '暂时无法验证登录状态，请重试' } }
          }
          return { data: null, error: null }
        })
        .catch(() => ({ data: null, error: { code: 'SESSION_UNAVAILABLE', message: '暂时无法验证登录状态，请重试' } }))
        .finally(() => {
          if (this.sessionPromise === request) this.sessionPromise = null
        })
      this.sessionPromise = request
    }
    return this.sessionPromise
  },

  async loadMyNickname(uid, version) {
    this.nicknameUserId = uid
    try {
      const { data, error } = await cloud.database
        .from('members')
        .select('nickname')
        .eq('owner_id', uid)
        .is('left_at', null)
        .limit(1)
      if (version !== this.sessionVersion) return
      if (error) {
        this.nicknameUserId = ''
        return
      }
      const row = data && data[0]
      this.globalData.myNickname = (row && row.nickname) || ''
    } catch (_) {
      if (version === this.sessionVersion) this.nicknameUserId = ''
    }
  },

  resetSession() {
    this.sessionVersion += 1
    this.sessionPromise = null
    this.nicknameUserId = ''
    this.globalData.myNickname = ''
    this.globalData.pendingInventoryFilter = null
  },

  loginWithWechat() {
    if (typeof cloud.auth.signInDevelopment === 'function') return cloud.auth.signInDevelopment()
    return new Promise((resolve) => {
      wx.login({
        success: ({ code }) => {
          const appid = wx.getAccountInfoSync().miniProgram.appId
          cloud.auth
            .signInWithWechat(code, appid)
            .then((res) => {
              this.resetSession()
              resolve(res)
            })
            .catch(() => {
              resolve({ data: null, error: { message: '微信登录失败，请重试' } })
            })
        },
        fail: (err) => {
          console.error('[Auth] wx.login failed', JSON.stringify({ stage: 'wx.login', message: err.errMsg }))
          resolve({ data: null, error: { message: '微信登录失败，请重试' } })
        },
      })
    })
  },
})
