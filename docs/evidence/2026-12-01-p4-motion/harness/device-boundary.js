// 机型边界：当前模拟器档位下四 Tab 各截一张，读取真实 screenWidth 并记录。
// 运行：DEVICE_TAG=375 NODE_PATH=... node device-boundary.js
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')

const TAG = process.env.DEVICE_TAG || 'unknown'
const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9445'
const OUT = path.resolve(__dirname, '../shots')
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const records = []
function record(name, extra) {
  const row = Object.assign({ name, at: new Date().toISOString() }, extra || {})
  records.push(row)
  console.log(name, JSON.stringify(extra || {}))
}

const TABS = [
  ['home', '/pages/home/home'],
  ['inventory', '/pages/inventory/inventory'],
  ['medication', '/pages/medication/medication'],
  ['profile', '/pages/profile/profile'],
]

async function feed(page, key) {
  if (key === 'home') {
    await page.setData({
      greeting: '下午好',
      statCards: [
        { filter: 'expired', label: '已过期', value: 2, unit: '件' },
        { filter: 'soon', label: '临期', value: 3, unit: '件' },
        { filter: 'low', label: '待补货', value: 1, unit: '件' },
      ],
    })
  } else if (key === 'inventory') {
    await page.setData({
      authState: 'ready', loading: false, household: { name: '测试家庭' },
      totalCount: 3, resultCount: 3,
      visibleItems: [
        { id: '1', name: '牛奶', emoji: '🥛', expiryText: '还有 3 天', stockText: '2 件' },
        { id: '2', name: '鸡蛋', emoji: '🥚', expiryText: '还有 9 天', stockText: '1 盒' },
        { id: '3', name: '面包', emoji: '🍞', expiryText: '今天到期', stockText: '1 袋' },
      ],
    })
  } else if (key === 'medication') {
    await page.setData({
      authState: 'ready', loadState: 'ready', todayText: '12 月 1 日',
      progress: { taken: 2, pending: 1, missed: 0, percent: 67 },
      timeline: [
        { id: 'd1', time: '08:00', name: '维生素 D', status: 'taken' },
        { id: 'd2', time: '13:00', name: '氨氯地平', status: 'pending' },
      ],
    })
  } else if (key === 'profile') {
    await page.setData({
      authState: 'ready', household: { name: '测试家庭' }, displayName: '测试用户',
      members: [{ id: '1', nickname: '测试用户', role: '管理员' }],
    })
  }
}

async function main() {
  const mp = await automator.connect({ wsEndpoint: WS })
  const sys = await mp.systemInfo()
  record('device', { tag: TAG, model: sys.model, width: sys.screenWidth, height: sys.screenHeight, dpr: sys.pixelRatio })
  // 抓图前清 saveFile
  await mp.evaluate(() => {
    const list = wx.getSavedFileList ? wx.getSavedFileList() : { fileList: [] }
    ;(list.fileList || []).forEach((f) => { try { wx.removeSavedFile({ filePath: f.filePath }) } catch (e) {} })
  })
  for (const [key, url] of TABS) {
    await mp.switchTab(url)
    await sleep(1600)
    const page = await mp.currentPage()
    await feed(page, key)
    await sleep(400)
    const file = path.join(OUT, `device-${TAG}-${key}.png`)
    await mp.screenshot({ path: file })
    const root = await page.$('.page-root')
    const tabs = await page.$('.tabs')
    record('tab:' + key, {
      page: page.path,
      file: path.relative(path.resolve(__dirname, '../..'), file).replace(/\\/g, '/'),
      rootClass: root ? await root.attribute('class') : null,
      tabBarClass: tabs ? await tabs.attribute('class') : null,
      tabBarSize: tabs ? await tabs.size() : null,
    })
  }
  await mp.disconnect()
  fs.writeFileSync(path.resolve(__dirname, `../logs/device-${TAG}.json`), JSON.stringify(records, null, 2) + '\n')
  console.log('done: ' + records.length + ' records')
}

main().catch((e) => { console.error('FAILED', e); process.exit(1) })
