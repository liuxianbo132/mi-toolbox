// 三态主题（跟随系统 / 强制浅色 / 强制深色）自检：解析逻辑、持久化、系统事件、页面挂载与样式作用域。
// 运行：node scripts/verify-theme.js
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const ROOT = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')

function storage(initial) {
  const data = Object.assign({}, initial)
  return {
    data,
    getStorageSync: (key) => (key in data ? data[key] : ''),
    setStorageSync: (key, value) => { data[key] = value },
  }
}

// 用 vm 加载 app.js，模拟一次冷启动；返回 { app, calls, theme }
function launch({ stored, systemTheme }) {
  const store = storage(stored || {})
  const calls = { nav: [], background: [], listeners: [] }
  const wx = {
    getStorageSync: store.getStorageSync,
    setStorageSync: store.setStorageSync,
    getUpdateManager() { return { onUpdateReady() {}, onUpdateFailed() {} } },
    getAppBaseInfo: () => ({ theme: systemTheme }),
    getSystemInfoSync: () => ({ theme: systemTheme }),
    onThemeChange(fn) { calls.listeners.push(fn) },
    setNavigationBarColor(options) { calls.nav.push(options) },
    setBackgroundColor(options) { calls.background.push(options) },
    showModal() {},
    showToast() {},
  }
  global.wx = wx
  delete require.cache[require.resolve('../utils/theme')]
  delete require.cache[require.resolve('../utils/care-mode')]
  const theme = require('../utils/theme')
  const careMode = require('../utils/care-mode')
  let app
  const context = {
    wx,
    App(config) { app = config },
    getCurrentPages: () => global.getCurrentPages(),
    setTimeout,
    require(request) {
      if (request === './utils/theme') return theme
      if (request === './utils/care-mode') return careMode
      return { cloud: { auth: { onAuthStateChange() {} }, database: { from() {} } } }
    },
  }
  vm.runInNewContext(read('app.js'), context)
  app.onLaunch()
  global.getApp = () => app
  return { app, calls, theme, wx }
}

function fakePage(theme) {
  const tabBar = { theme: '', syncTheme(next) { this.theme = next } }
  const page = {
    data: { themeClass: '' },
    setData(values) { Object.assign(this.data, values) },
    getTabBar() { return tabBar },
  }
  page.tabBar = tabBar
  return page
}

function withCurrentPage(page) {
  global.getCurrentPages = () => [page]
}

function main() {
  // 场景 1：系统浅色 + 强制深色
  {
    const { app, calls } = launch({ stored: { mi_theme_mode_v1: 'dark' }, systemTheme: 'light' })
    const page = fakePage()
    withCurrentPage(page)
    app.applyCurrentPage()
    assert.equal(app.getThemeMode(), 'dark')
    assert.equal(app.getTheme(), 'dark')
    assert.equal(page.data.themeClass, 'theme-dark')
    assert.equal(page.tabBar.theme, 'dark')
    const nav = calls.nav[calls.nav.length - 1]
    assert.equal(nav.frontColor, '#ffffff')
    assert.equal(nav.backgroundColor, '#171512')
    const bg = calls.background[calls.background.length - 1]
    assert.equal(bg.backgroundColor, '#171512')
    assert.equal(bg.backgroundColorTop, '#171512')
    assert.equal(bg.backgroundColorBottom, '#171512')
  }

  // 场景 2：系统深色 + 强制浅色
  {
    const { app, calls } = launch({ stored: { mi_theme_mode_v1: 'light' }, systemTheme: 'dark' })
    const page = fakePage()
    withCurrentPage(page)
    app.applyCurrentPage()
    assert.equal(app.getTheme(), 'light')
    assert.equal(page.data.themeClass, 'theme-light')
    const nav = calls.nav[calls.nav.length - 1]
    assert.equal(nav.frontColor, '#000000')
    assert.equal(nav.backgroundColor, '#faf5ec')
    assert.equal(calls.background[calls.background.length - 1].backgroundColor, '#faf5ec')
  }

  // 场景 3：跟随系统，系统双向切换都要重新解析
  {
    const { app, calls } = launch({ stored: {}, systemTheme: 'light' })
    const page = fakePage()
    withCurrentPage(page)
    app.applyCurrentPage()
    assert.equal(app.getThemeMode(), 'system')
    assert.equal(app.getTheme(), 'light')
    assert.equal(page.data.themeClass, 'theme-light')
    calls.listeners.forEach((fn) => fn({ theme: 'dark' }))
    assert.equal(app.getTheme(), 'dark')
    assert.equal(page.data.themeClass, 'theme-dark')
    calls.listeners.forEach((fn) => fn({ theme: 'light' }))
    assert.equal(app.getTheme(), 'light')
    assert.equal(page.data.themeClass, 'theme-light')
  }

  // 场景 4：手动模式下系统变色，保留手动选择（并把原生导航栏再压回手动主题）
  {
    const { app, calls } = launch({ stored: { mi_theme_mode_v1: 'light' }, systemTheme: 'light' })
    const page = fakePage()
    withCurrentPage(page)
    app.applyCurrentPage()
    const before = calls.nav.length
    calls.listeners.forEach((fn) => fn({ theme: 'dark' }))
    assert.equal(app.getThemeMode(), 'light')
    assert.equal(app.getTheme(), 'light')
    assert.equal(page.data.themeClass, 'theme-light')
    const after = calls.nav.slice(before)
    assert.ok(after.length >= 1, '手动模式在系统变色后应重新下发生导航栏颜色')
    assert.equal(after[0].backgroundColor, '#faf5ec')
    assert.equal(after[0].frontColor, '#000000')
  }

  // 场景 5：杀进程/重启后恢复上次选择（写入 → 新进程冷启动读回）
  {
    const { app, calls } = launch({ stored: { mi_theme_mode_v1: 'dark' }, systemTheme: 'dark' })
    assert.equal(app.getThemeMode(), 'dark')
    app.setThemeMode('light')
    assert.equal(calls.listeners.length, 1)
    assert.equal(global.wx.getStorageSync('mi_theme_mode_v1'), 'light')
    // 再次冷启动：模拟杀进程后重新 onLaunch
    const restart = launch({ stored: { mi_theme_mode_v1: 'light' }, systemTheme: 'dark' })
    assert.equal(restart.app.getThemeMode(), 'light')
    assert.equal(restart.app.getTheme(), 'light')
  }

  // 非法/空值回退到跟随系统
  {
    const { app } = launch({ stored: { mi_theme_mode_v1: 'sepia' }, systemTheme: 'dark' })
    assert.equal(app.getThemeMode(), 'system')
    assert.equal(app.getTheme(), 'dark')
  }

  // ---- 静态挂载核对：每个页面根节点与 onShow、自定义 tab、样式作用域 ----
  const appJson = JSON.parse(read('app.json'))
  const pages = appJson.pages
  pages.forEach((pagePath) => {
    const wxml = read(pagePath + '.wxml')
    const js = read(pagePath + '.js')
    assert.ok(/class="[^"]*page-root[^"]*\{\{themeClass\}\}"/.test(wxml), pagePath + ' 根节点缺少 {{themeClass}}')
    assert.ok(js.includes("require('../../utils/theme')"), pagePath + ' 缺少 theme 模块引用')
    assert.ok(js.includes('theme.applyPage(this'), pagePath + ' onShow 未应用主题')
  })
  assert.equal(pages.length, 14)

  const appWxss = read('app.wxss').split(String.fromCharCode(13)).join('')
  assert.ok(appWxss.includes('.theme-dark {'), 'app.wxss 缺少 .theme-dark 作用域')
  assert.ok(appWxss.includes('page,\n.theme-light {'), 'app.wxss 浅色作用域未与 page 合并')
  assert.ok(!appWxss.includes('prefers-color-scheme: dark'), '不应再依赖系统媒体查询强制深色')
  const start = appWxss.indexOf('.theme-dark {')
  const darkBlock = appWxss.slice(start, appWxss.indexOf('\n}', start))
  ;['--warm-bg: #171512', '--warm-surface: #24211d', '--state-action-bg: #3f7148', '--color-red: #ff8d85',
    '--color-bg: var(--warm-bg)', '--color-card: var(--warm-surface)', '--color-text-1: var(--warm-ink)'].forEach((token) => {
    assert.ok(darkBlock.includes(token), '深色令牌缺失: ' + token)
  })

  const stateView = read('components/state-view/state-view.wxss').split(String.fromCharCode(13)).join('')
  assert.ok(stateView.includes('var(--state-action-bg, var(--color-primary-ink, #307041))'), 'state-view 未使用主题令牌')
  assert.ok(!stateView.includes('prefers-color-scheme: dark'), 'state-view 不应再用媒体查询')

  const tabWxss = read('custom-tab-bar/index.wxss').split(String.fromCharCode(13)).join('')
  assert.ok(tabWxss.includes('.tabs.theme-dark {'), 'custom-tab-bar 缺少深色作用域')
  assert.ok(tabWxss.includes('var(--tab-active-bg)'), 'custom-tab-bar 选中底未使用主题令牌')
  assert.ok(read('custom-tab-bar/index.wxml').includes("theme === 'dark' ? 'theme-dark' : 'theme-light'"), 'tab 结构未挂主题 class')
  assert.ok(read('custom-tab-bar/index.js').includes('syncTheme'), 'tab 组件缺少 syncTheme')

  const profile = read('pages/profile/profile.wxml')
  ;['onthemodechange', 'aria-role="radiogroup"', 'aria-role="radio"', 'aria-checked'].forEach((needle) => {
    assert.ok(profile.includes(needle), '设置页缺少: ' + needle)
  })

  console.log('PASS: 三态主题解析、持久化、系统事件与手动模式锁定')
  console.log('PASS: 14 个页面根节点与 onShow、custom-tab-bar、app.wxss 深色作用域挂载')
  console.log('PASS: state-view 空态按钮对比度令牌与设置页可读屏分段控件')
}

try {
  main()
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
