// V3.1 P2 · 底部导航毛玻璃 + 可靠降级 · 开发者工具模拟器实测驱动（miniprogram-automator）
// 需要：微信开发者工具已登录；项目通过 `cli auto --project <隔离 AppID 副本> --auto-port 9421` 启动。
// 运行：NODE_PATH=<miniprogram-automator 与 pngjs 所在 node_modules> node harness/drive.js
//
// 覆盖：三模式（跟随系统/强制浅色/强制深色）× 四 Tab；长列表滚到底、空态、筛选弹层、扫码弹层；
// 降级模拟（tabBar.setForcedSolid(true)）下的关键图；每张截图记录 tab 材质状态与像素抽样。
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')
let PNG = null
try { PNG = require('pngjs').PNG } catch (error) { PNG = null }

const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9421'
const OUT = path.resolve(__dirname, '../shots')
const LOG = path.resolve(__dirname, '../logs')
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(LOG, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const records = []

function sample(file) {
  if (!PNG) return null
  try {
    const png = PNG.sync.read(fs.readFileSync(file))
    const hex = (fx, fy) => {
      const x = Math.min(png.width - 1, Math.max(0, Math.round(png.width * fx)))
      const y = Math.min(png.height - 1, Math.max(0, Math.round(png.height * fy)))
      const i = (png.width * y + x) << 2
      return '#' + [png.data[i], png.data[i + 1], png.data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')
    }
    // tabMat：材质左段（避开图标/文字）；tabRight：材质右段；gutter：材质左外的页面内容（内容从 tab 下穿过）
    return { tabMat: hex(0.1, 0.905), tabRight: hex(0.88, 0.955), gutter: hex(0.02, 0.905), pageBg: hex(0.02, 0.6) }
  } catch (error) {
    return null
  }
}

function log(entry) {
  records.push(Object.assign({ at: new Date().toISOString() }, entry))
  console.log(JSON.stringify(entry))
  fs.writeFileSync(path.join(LOG, 'scenario-log.json'), JSON.stringify(records, null, 2) + '\n')
}

async function state(mp) {
  const info = await mp.evaluate(() => {
    const pages = getCurrentPages()
    const page = pages[pages.length - 1]
    const tabBar = typeof page.getTabBar === 'function' ? page.getTabBar() : null
    return {
      mode: getApp().globalData.themeMode,
      theme: getApp().globalData.theme,
      system: wx.getSystemInfoSync().theme,
      material: tabBar ? tabBar.data.material : null,
      materialReason: tabBar ? tabBar.data.materialReason : null,
    }
  })
  const page = await mp.currentPage()
  const tabsBar = await page.$('.tabs')
  const className = tabsBar ? await tabsBar.attribute('class') : ''
  return Object.assign({ page: page.path, tabsClass: className }, info)
}

async function shot(mp, name) {
  const file = path.join(OUT, name + '.png')
  const data = await mp.screenshot({})
  fs.writeFileSync(file, Buffer.from(data, 'base64'))
  const st = await state(mp)
  log(Object.assign({ name, file: path.basename(file), pixels: sample(file) }, st))
  await sleep(150)
}

async function setMode(mp, mode) {
  await mp.evaluate((m) => { getApp().setThemeMode(m) }, mode)
  await sleep(700)
}

const TABS = [
  ['home', '/pages/home/home'],
  ['inventory', '/pages/inventory/inventory'],
  ['medication', '/pages/medication/medication'],
  ['profile', '/pages/profile/profile'],
]

const LIST_ITEMS = Array.from({ length: 30 }, (_, i) => ({
  id: 'it-' + (i + 1),
  name: '长列表物品 ' + String(i + 1).padStart(2, '0'),
  stockText: '数量：' + ((i % 5) + 1),
  spec: i % 3 === 0 ? '500ml' : '',
  totalQty: (i % 5) + 1,
  expiryLabel: i % 4 === 0 ? '已过期 ' + (i + 1) + ' 天' : '剩余 ' + (i * 9 + 3) + ' 天',
  expiryClass: i % 4 === 0 ? 'expired' : 'safe',
  illu: '/assets/illustrations/v3/products/' + ['bread.png', 'drink.png', 'cooking-oil.png', 'cat-dry-food.png'][i % 4],
  lowStock: i % 7 === 3,
}))

async function injectList(page) {
  await page.setData({
    authState: 'ready',
    loading: false,
    loadError: '',
    household: { name: '小咪家' },
    totalCount: 30,
    resultCount: 30,
    visibleItems: LIST_ITEMS,
  })
  await sleep(600)
}

async function main() {
  const mp = await automator.connect({ wsEndpoint: WS })
  const miniProgram = mp

  // ---- 抓图前清 saveFile（任务要求）----
  const cleaned = await miniProgram.evaluate(() => new Promise((resolve) => {
    wx.getSavedFileList({
      success: ({ fileList }) => {
        const pending = (fileList || []).map((f) => new Promise((done) => wx.removeSavedFile({ filePath: f.filePath, complete: done })))
        Promise.all(pending).then(() => resolve({ before: (fileList || []).length }))
      },
      fail: (error) => resolve({ error: error && error.errMsg }),
    })
  }))
  log({ name: 'clean-save-file', result: cleaned })

  await miniProgram.reLaunch('/pages/profile/profile')
  await sleep(1800)

  // ---- 三种模式 × 四 Tab（材质=blur，能力检测走真实链路）----
  for (const [mode, modeName] of [['system', 'follow-system'], ['light', 'forced-light'], ['dark', 'forced-dark']]) {
    await setMode(miniProgram, mode)
    for (const [key, url] of TABS) {
      await miniProgram.switchTab(url)
      await sleep(1300)
      await shot(miniProgram, String(records.length).padStart(2, '0') + '-' + modeName + '-tab-' + key)
    }
  }

  // ---- 内容从 tabbar 下穿过（深色玻璃）：长列表滚到底 / 空态 / 筛选弹层 / 扫码弹层 ----
  await setMode(miniProgram, 'dark')
  await miniProgram.switchTab('/pages/inventory/inventory')
  await sleep(1300)
  let page = await miniProgram.currentPage()
  await injectList(page)
  await shot(miniProgram, String(records.length).padStart(2, '0') + '-dark-list-top')
  await miniProgram.pageScrollTo(4000)
  await sleep(900)
  await shot(miniProgram, String(records.length).padStart(2, '0') + '-dark-list-bottom')

  await page.setData({ totalCount: 0, resultCount: 0, visibleItems: [] })
  await miniProgram.pageScrollTo(0)
  await sleep(600)
  await shot(miniProgram, String(records.length).padStart(2, '0') + '-dark-empty')

  await injectList(page)
  await miniProgram.evaluate(() => {
    const pages = getCurrentPages()
    pages[pages.length - 1].toggleFilters()
  })
  await sleep(700)
  await shot(miniProgram, String(records.length).padStart(2, '0') + '-dark-filter-sheet')
  await miniProgram.evaluate(() => {
    const pages = getCurrentPages()
    pages[pages.length - 1].closeFilters()
  })
  await sleep(500)

  // 扫码弹层（原生 ActionSheet，tab 仍在渲染树中）
  await miniProgram.switchTab('/pages/home/home')
  await sleep(1200)
  page = await miniProgram.currentPage()
  const scanButton = await page.$('.scan-button')
  if (scanButton) {
    await scanButton.tap()
    await sleep(900)
    await shot(miniProgram, String(records.length).padStart(2, '0') + '-dark-scan-actionsheet')
  }

  // ---- 降级模拟（solid）：强制开关下拍关键图，随后恢复 blur 验证可逆 ----
  await miniProgram.evaluate(() => {
    const pages = getCurrentPages()
    const tabBar = pages[pages.length - 1].getTabBar()
    tabBar.setForcedSolid(true)
  })
  await sleep(500)
  for (const [mode, modeName] of [['light', 'forced-light'], ['dark', 'forced-dark']]) {
    await setMode(miniProgram, mode)
    for (const [key, url] of TABS.slice(0, 2)) {
      await miniProgram.switchTab(url)
      await sleep(1300)
      await shot(miniProgram, String(records.length).padStart(2, '0') + '-solid-' + modeName + '-tab-' + key)
    }
    if (mode === 'dark') {
      page = await miniProgram.currentPage()
      await injectList(page)
      await miniProgram.pageScrollTo(4000)
      await sleep(900)
      await shot(miniProgram, String(records.length).padStart(2, '0') + '-solid-dark-list-bottom')
      await page.setData({ totalCount: 0, resultCount: 0, visibleItems: [] })
      await miniProgram.pageScrollTo(0)
      await sleep(600)
      await shot(miniProgram, String(records.length).padStart(2, '0') + '-solid-dark-empty')
    }
  }

  // 恢复自动检测，确认可逆
  await miniProgram.evaluate(() => {
    const pages = getCurrentPages()
    const tabBar = pages[pages.length - 1].getTabBar()
    tabBar.setForcedSolid(false)
  })
  await sleep(600)
  await shot(miniProgram, String(records.length).padStart(2, '0') + '-solid-restored-blur')

  await miniProgram.disconnect()
  console.log('done: ' + records.length + ' records')
}

main().catch((error) => {
  console.error('FAILED', error)
  try { fs.writeFileSync(path.join(LOG, 'scenario-log.json'), JSON.stringify(records, null, 2) + '\n') } catch (_) {}
  process.exit(1)
})
