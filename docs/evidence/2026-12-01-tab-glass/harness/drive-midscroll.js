// 补充证据：滚动中途让列表卡片直接压在 tab 材质下，对比毛玻璃（透出模糊内容）与强制实底（均匀底色）。
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')
let PNG = null
try { PNG = require('pngjs').PNG } catch (error) { PNG = null }

const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9421'
const OUT = path.resolve(__dirname, '../shots')
const LOG_FILE = path.resolve(__dirname, '../logs/scenario-log.json')
const records = fs.existsSync(LOG_FILE) ? JSON.parse(fs.readFileSync(LOG_FILE, 'utf8')) : []

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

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
    return { tabMat: hex(0.1, 0.905), tabMid: hex(0.35, 0.93), tabRight: hex(0.88, 0.955), gutter: hex(0.02, 0.905) }
  } catch (error) {
    return null
  }
}

function log(entry) {
  records.push(Object.assign({ at: new Date().toISOString() }, entry))
  fs.writeFileSync(LOG_FILE, JSON.stringify(records, null, 2) + '\n')
  console.log(JSON.stringify(entry))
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

async function main() {
  const mp = await automator.connect({ wsEndpoint: WS })

  for (const [mode, modeName] of [['dark', 'dark'], ['light', 'light']]) {
    await mp.evaluate((m) => { getApp().setThemeMode(m) }, mode)
    await mp.switchTab('/pages/inventory/inventory')
    await sleep(1400)
    const page = await mp.currentPage()
    await page.setData({
      authState: 'ready', loading: false, loadError: '', household: { name: '小咪家' },
      totalCount: 30, resultCount: 30, visibleItems: LIST_ITEMS,
    })
    await sleep(600)
    await mp.pageScrollTo(500)
    await sleep(900)
    // 毛玻璃（自动检测）
    const blurState = await mp.evaluate(() => {
      const tabBar = getCurrentPages()[getCurrentPages().length - 1].getTabBar()
      return { material: tabBar.data.material, materialReason: tabBar.data.materialReason }
    })
    let name = String(records.length + 1).padStart(2, '0') + '-' + modeName + '-mid-scroll-blur'
    let data = await mp.screenshot({})
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(data, 'base64'))
    log(Object.assign({ name, file: name + '.png', pixels: sample(path.join(OUT, name + '.png')) }, blurState))

    // 强制实底对照
    await mp.evaluate(() => { getCurrentPages()[getCurrentPages().length - 1].getTabBar().setForcedSolid(true) })
    await sleep(600)
    const solidState = await mp.evaluate(() => {
      const tabBar = getCurrentPages()[getCurrentPages().length - 1].getTabBar()
      return { material: tabBar.data.material, materialReason: tabBar.data.materialReason }
    })
    name = String(records.length + 1).padStart(2, '0') + '-' + modeName + '-mid-scroll-solid'
    data = await mp.screenshot({})
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(data, 'base64'))
    log(Object.assign({ name, file: name + '.png', pixels: sample(path.join(OUT, name + '.png')) }, solidState))

    await mp.evaluate(() => { getCurrentPages()[getCurrentPages().length - 1].getTabBar().setForcedSolid(false) })
    await sleep(400)
  }

  await mp.disconnect()
  console.log('done')
}

main().catch((error) => { console.error('FAILED', error); process.exit(1) })
