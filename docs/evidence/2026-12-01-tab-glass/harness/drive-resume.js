// 恢复执行：扫码弹层 + 降级模拟（solid）阶段；沿用 drive.js 的记录格式，接续已有 scenario-log.json。
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')
let PNG = null
try { PNG = require('pngjs').PNG } catch (error) { PNG = null }

const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9421'
const OUT = path.resolve(__dirname, '../shots')
const LOG = path.resolve(__dirname, '../logs')
const LOG_FILE = path.join(LOG, 'scenario-log.json')
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(LOG, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const records = fs.existsSync(LOG_FILE) ? JSON.parse(fs.readFileSync(LOG_FILE, 'utf8')) : []
// 上次中断可能留下未收尾的记录序号，从实际条数续接
if (records.length) console.log('resume from ' + records.length + ' records')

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
    return { tabMat: hex(0.1, 0.905), tabRight: hex(0.88, 0.955), gutter: hex(0.02, 0.905), pageBg: hex(0.02, 0.6) }
  } catch (error) {
    return null
  }
}

function log(entry) {
  records.push(Object.assign({ at: new Date().toISOString() }, entry))
  console.log(JSON.stringify(entry))
  fs.writeFileSync(LOG_FILE, JSON.stringify(records, null, 2) + '\n')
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
  return Object.assign({ page: page.path }, info)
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

async function setForcedSolid(mp, on) {
  await mp.evaluate((value) => {
    const pages = getCurrentPages()
    pages[pages.length - 1].getTabBar().setForcedSolid(value)
  }, on)
  await sleep(600)
}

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

  // ---- 扫码弹层（原生 ActionSheet，深色玻璃）----
  await mp.reLaunch('/pages/home/home')
  await sleep(1800)
  await setMode(mp, 'dark')
  const page = await mp.currentPage()
  const scanButton = await page.$('.scan-button')
  if (scanButton) {
    await scanButton.tap()
    await sleep(900)
    await shot(mp, '17-dark-scan-actionsheet')
  } else {
    log({ name: '17-dark-scan-actionsheet', skipped: 'scan button not found' })
  }

  // ---- 降级模拟（solid 强制实底）----
  await setForcedSolid(mp, true)
  await shot(mp, '18-solid-precheck-home-dark')
  for (const [mode, modeName] of [['light', 'forced-light'], ['dark', 'forced-dark']]) {
    await setMode(mp, mode)
    for (const url of ['/pages/home/home', '/pages/inventory/inventory']) {
      await mp.switchTab(url)
      await sleep(1300)
      const key = url.indexOf('home') >= 0 ? 'home' : 'inventory'
      await shot(mp, String(records.length).padStart(2, '0') + '-solid-' + modeName + '-tab-' + key)
    }
    if (mode === 'dark') {
      const inv = await mp.currentPage()
      await injectList(inv)
      await mp.pageScrollTo(4000)
      await sleep(900)
      await shot(mp, String(records.length).padStart(2, '0') + '-solid-dark-list-bottom')
      await inv.setData({ totalCount: 0, resultCount: 0, visibleItems: [] })
      await mp.pageScrollTo(0)
      await sleep(600)
      await shot(mp, String(records.length).padStart(2, '0') + '-solid-dark-empty')
    }
  }

  // ---- 恢复自动检测，验证可逆 ----
  await setForcedSolid(mp, false)
  await shot(mp, String(records.length).padStart(2, '0') + '-restored-auto-blur')

  await mp.disconnect()
  console.log('done: ' + records.length + ' records total')
}

main().catch((error) => {
  console.error('FAILED', error)
  try { fs.writeFileSync(LOG_FILE, JSON.stringify(records, null, 2) + '\n') } catch (_) {}
  process.exit(1)
})
