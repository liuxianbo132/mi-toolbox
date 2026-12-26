// 三态主题：跟随系统 / 强制浅色 / 强制深色（仅本机，wx 本地存储持久化）
// 解析结果只有 light | dark 两种，JS 把它挂到页面根节点与 custom-tab-bar 上，
// 由 app.wxss 的 .theme-light / .theme-dark 作用域提供 CSS 变量。

const THEME_MODE_KEY = 'mi_theme_mode_v1'
const THEME_MODES = ['system', 'light', 'dark']
const THEME_LABELS = { system: '跟随系统', light: '浅色', dark: '深色' }

// 原生导航栏与窗口底色必须与 theme.json 的字面值一致，避免手动主题和系统主题打架。
const THEME_PALETTE = {
  light: {
    className: 'theme-light',
    navigationBarFront: '#000000',
    navigationBarBackground: '#faf5ec',
    backgroundColor: '#faf5ec',
  },
  dark: {
    className: 'theme-dark',
    navigationBarFront: '#ffffff',
    navigationBarBackground: '#171512',
    backgroundColor: '#171512',
  },
}

function api() {
  return typeof wx !== 'undefined' ? wx : null
}

function normalizeMode(mode) {
  return THEME_MODES.indexOf(mode) >= 0 ? mode : 'system'
}

function readMode() {
  try {
    const wxApi = api()
    if (!wxApi || typeof wxApi.getStorageSync !== 'function') return 'system'
    return normalizeMode(wxApi.getStorageSync(THEME_MODE_KEY))
  } catch (error) {
    return 'system'
  }
}

function writeMode(mode) {
  const normalized = normalizeMode(mode)
  try {
    const wxApi = api()
    if (wxApi && typeof wxApi.setStorageSync === 'function') wxApi.setStorageSync(THEME_MODE_KEY, normalized)
  } catch (error) {
    // 存储失败不影响本次会话的显示，下次启动回退到默认值。
  }
  return normalized
}

function systemTheme() {
  try {
    const wxApi = api()
    if (wxApi && typeof wxApi.getAppBaseInfo === 'function') {
      const info = wxApi.getAppBaseInfo()
      if (info && info.theme === 'dark') return 'dark'
      if (info && typeof info.theme === 'string') return 'light'
    }
    if (wxApi && typeof wxApi.getSystemInfoSync === 'function') {
      const info = wxApi.getSystemInfoSync()
      if (info && info.theme === 'dark') return 'dark'
    }
  } catch (error) {
    // 拿不到系统外观时按浅色处理。
  }
  return 'light'
}

// 手动模式完全忽略系统外观；跟随系统才用 system 参数。
function resolveTheme(mode, system) {
  const normalized = normalizeMode(mode)
  if (normalized === 'dark') return 'dark'
  if (normalized === 'light') return 'light'
  return system === 'dark' ? 'dark' : 'light'
}

function palette(theme) {
  return theme === 'dark' ? THEME_PALETTE.dark : THEME_PALETTE.light
}

function applyNativeChrome(theme) {
  const wxApi = api()
  const colors = palette(theme)
  // Even with a custom navigation area, WeChat owns the status bar and capsule.
  if (wxApi && typeof wxApi.setNavigationBarColor === 'function') {
    wxApi.setNavigationBarColor({
      frontColor: colors.navigationBarFront,
      backgroundColor: colors.navigationBarBackground,
      animation: { duration: 0, timingFunc: 'linear' },
      fail() {},
    })
  }
  if (wxApi && typeof wxApi.setBackgroundColor === 'function') {
    wxApi.setBackgroundColor({
      backgroundColor: colors.backgroundColor,
      backgroundColorTop: colors.backgroundColor,
      backgroundColorBottom: colors.backgroundColor,
      fail() {},
    })
  }
}

const REDUCED_MOTION_KEY = 'mi_reduced_motion'

function isReducedMotion() {
  const wxApi = api()
  try {
    if (!wxApi || typeof wxApi.getStorageSync !== 'function') return false
    const value = wxApi.getStorageSync(REDUCED_MOTION_KEY)
    return value === true || value === 'true' || value === 1 || value === '1'
  } catch (error) {
    return false
  }
}

// 每个页面 onShow 调用：写入根节点 class、原生导航栏颜色、窗口底色、动效偏好与底部 tab。
function applyPage(page) {
  let app = null
  try {
    if (typeof getApp === 'function') app = getApp()
  } catch (error) {
    app = null
  }
  const theme = app && typeof app.getTheme === 'function' ? app.getTheme() : resolveTheme(readMode(), systemTheme())
  const themeClass = palette(theme).className
  const motionClass = isReducedMotion() ? 'motion-off' : ''
  if (page && typeof page.setData === 'function' && page.data) {
    const patch = {}
    if (page.data.themeClass !== themeClass) patch.themeClass = themeClass
    if (page.data.motionClass !== motionClass) patch.motionClass = motionClass
    if (Object.keys(patch).length) page.setData(patch)
  }
  applyNativeChrome(theme)
  if (page && typeof page.getTabBar === 'function') {
    const tabBar = page.getTabBar()
    if (tabBar && typeof tabBar.syncTheme === 'function') tabBar.syncTheme(theme)
    if (tabBar && typeof tabBar.syncMotion === 'function') tabBar.syncMotion(!!motionClass)
  }
  return theme
}

module.exports = {
  THEME_MODE_KEY,
  THEME_MODES,
  THEME_LABELS,
  THEME_PALETTE,
  normalizeMode,
  readMode,
  writeMode,
  systemTheme,
  resolveTheme,
  palette,
  applyPage,
}
