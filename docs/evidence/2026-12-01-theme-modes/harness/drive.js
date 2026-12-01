// 三态主题 · 开发者工具模拟器实测驱动（miniprogram-automator）
// 需要：微信开发者工具已登录；项目通过 `cli auto --project <隔离 AppID 副本> --auto-port 9420` 启动。
// 运行：NODE_PATH=<miniprogram-automator 所在 node_modules> node harness/drive.js
//
// 说明：模拟器当前系统外观固定为浅色，无法通过 CLI 切换。
// 需要“系统深色”的分支用 mockWxMethod('getSystemInfoSync', { theme: 'dark' })
// 改变应用的系统外观输入，再走 getApp().initTheme() 重新解析（与 onThemeChange 同一解析函数）；
// 这能验证渲染与解析，但不能替代真机/模拟器外观切换，报告里单独标注为缺口。
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')

const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9420'
const OUT = path.resolve(__dirname, '../shots')
const LOG = path.resolve(__dirname, '../logs')
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(LOG, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []

function record(name, extra) {
  results.push(Object.assign({ name, at: new Date().toISOString() }, extra))
  console.log(name, JSON.stringify(extra))
}

async function shot(mp, name) {
  const file = path.join(OUT, name + '.png')
  const data = await mp.screenshot({})
  fs.writeFileSync(file, Buffer.from(data, 'base64'))
  record('screenshot:' + name, { file: path.relative(path.resolve(__dirname, '../..'), file).replace(/\\/g, '/') })
}

async function state(mp) {
  const app = await mp.evaluate(() => {
    const instance = getApp()
    return {
      mode: instance.globalData.themeMode,
      theme: instance.globalData.theme,
      system: wx.getSystemInfoSync().theme,
    }
  })
  const page = await mp.currentPage()
  const root = await page.$('.page-root')
  const className = root ? await root.attribute('class') : ''
  return Object.assign({ page: page.path, rootClass: className }, app)
}

async function setModeByTap(mp, label) {
  const page = await mp.currentPage()
  const options = await page.$$('.theme-option')
  for (const option of options) {
    if ((await option.text()) === label) {
      await option.tap()
      await sleep(500)
      return true
    }
  }
  throw new Error('未找到主题分段: ' + label)
}

async function main() {
  const mp = automator.connect({ wsEndpoint: WS })
  const miniProgram = await mp

  // ---------- 场景 A：系统浅色（真实模拟器外观）----------
  await miniProgram.reLaunch('/pages/profile/profile')
  await sleep(1500)
  // 上一次运行可能留下手动选择：先回到“跟随系统”，建立浅色基线
  await setModeByTap(miniProgram, '跟随系统')
  await sleep(500)
  await shot(miniProgram, '01-profile-follow-system-light')
  record('A0 系统浅色 + 跟随系统', await state(miniProgram))

  await setModeByTap(miniProgram, '深色')
  await shot(miniProgram, '02-profile-system-light-forced-dark')
  record('A1 系统浅色 + 强制深色', await state(miniProgram))

  // 四个 Tab 在强制深色下的导航栏 / 底部 tab / 页面底色
  const tabs = [
    ['home', '/pages/home/home', '03-tab-home-forced-dark'],
    ['inventory', '/pages/inventory/inventory', '04-tab-inventory-forced-dark'],
    ['medication', '/pages/medication/medication', '05-tab-medication-forced-dark'],
    ['profile', '/pages/profile/profile', '06-tab-profile-forced-dark'],
  ]
  for (const [key, url, name] of tabs) {
    await miniProgram.switchTab(url)
    await sleep(1200)
    const page = await miniProgram.currentPage()
    const tabsBar = await page.$('.tabs')
    const tabsClass = tabsBar ? await tabsBar.attribute('class') : ''
    record('A2 tab ' + key, { page: page.path, tabClass: tabsClass })
    await shot(miniProgram, name)
  }

  // 共用组件 state-view：物品详情加载失败态（带“重新加载”实底按钮）
  await miniProgram.navigateTo('/pages/item/item?id=1')
  await sleep(1500)
  {
    // 无家庭数据时物品详情是“不存在”空态；这里注入 error 态，专门检查带实底按钮的共用空态样式
    const page = await miniProgram.currentPage()
    await page.setData({ loadState: 'error', loadError: '物品信息暂时无法加载，请重试' })
    await sleep(500)
    // 组件内部节点不在 page.$ 的选择器作用域内，组件外观以截图为准
    record('A3 state-view 深色（注入 error 态）', { page: page.path })
    await shot(miniProgram, '07-state-view-forced-dark')
  }
  await miniProgram.navigateBack()
  await sleep(800)

  // ---------- 场景 B：系统深色（模拟）+ 强制浅色 ----------
  await setModeByTap(miniProgram, '浅色')
  await miniProgram.mockWxMethod('getSystemInfoSync', { theme: 'dark' })
  await miniProgram.evaluate(() => { getApp().initTheme(); getApp().applyCurrentPage() })
  await sleep(800)
  await shot(miniProgram, '08-profile-system-dark-forced-light')
  record('B1 系统深色 + 强制浅色', await state(miniProgram))

  await miniProgram.navigateTo('/pages/item/item?id=1')
  await sleep(1500)
  {
    const page = await miniProgram.currentPage()
    await page.setData({ loadState: 'error', loadError: '物品信息暂时无法加载，请重试' })
    await sleep(500)
    record('B2 state-view 浅色（系统深色，注入 error 态）', { page: page.path })
    await shot(miniProgram, '09-state-view-forced-light')
  }
  await miniProgram.navigateBack()
  await sleep(800)

  // ---------- 场景 C：跟随系统，双向切换 ----------
  await setModeByTap(miniProgram, '跟随系统')
  await miniProgram.mockWxMethod('getSystemInfoSync', { theme: 'dark' })
  await miniProgram.evaluate(() => { getApp().initTheme(); getApp().applyCurrentPage() })
  await sleep(800)
  await shot(miniProgram, '10-profile-follow-system-dark')
  record('C1 跟随系统 → 系统深色', await state(miniProgram))

  await miniProgram.mockWxMethod('getSystemInfoSync', { theme: 'light' })
  await miniProgram.evaluate(() => { getApp().initTheme(); getApp().applyCurrentPage() })
  await sleep(800)
  await shot(miniProgram, '11-profile-follow-system-light')
  record('C2 跟随系统 → 系统浅色', await state(miniProgram))

  // ---------- 场景 D：手动模式锁定（系统输入切换不影响）----------
  await setModeByTap(miniProgram, '深色')
  await miniProgram.mockWxMethod('getSystemInfoSync', { theme: 'light' })
  await miniProgram.evaluate(() => { getApp().initTheme(); getApp().applyCurrentPage() })
  await sleep(700)
  record('D1 手动深色，系统浅色', await state(miniProgram))
  await shot(miniProgram, '12-manual-dark-system-light')

  await miniProgram.mockWxMethod('getSystemInfoSync', { theme: 'dark' })
  await miniProgram.evaluate(() => { getApp().initTheme(); getApp().applyCurrentPage() })
  await sleep(700)
  record('D2 手动深色，系统深色', await state(miniProgram))
  await shot(miniProgram, '13-manual-dark-system-dark')

  await miniProgram.restoreWxMethod('getSystemInfoSync')
  await sleep(300)

  // ---------- 场景 E 前置：把选择固定为深色，供重启后核对 ----------
  await setModeByTap(miniProgram, '深色')
  record('E0 重启前', await state(miniProgram))

  await miniProgram.disconnect()
  fs.writeFileSync(path.join(LOG, 'scenario-log.json'), JSON.stringify(results, null, 2) + '\n')
  console.log('done: ' + results.length + ' records')
}

main().catch((error) => {
  console.error('FAILED', error)
  try {
    fs.writeFileSync(path.join(LOG, 'scenario-log.json'), JSON.stringify(results, null, 2) + '\n')
  } catch (_) {}
  process.exit(1)
})
