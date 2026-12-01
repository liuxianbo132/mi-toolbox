// 场景 5：杀进程/重启后恢复上次选择。
// 用法：node harness/restart.js before   → 记录重启前状态
//      （外部执行 cli close + cli auto，等价于关掉小程序再冷启动）
//      node harness/restart.js after    → 记录重启后状态与截图
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')

const phase = process.argv[2] || 'before'
const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9420'
const OUT = path.resolve(__dirname, '../shots')
const LOG = path.resolve(__dirname, '../logs')
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(LOG, { recursive: true })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function main() {
  const miniProgram = await automator.connect({ wsEndpoint: WS })
  await sleep(1200)
  let page = await miniProgram.currentPage()
  if (phase === 'after') {
    await miniProgram.reLaunch('/pages/profile/profile')
    await sleep(1500)
    page = await miniProgram.currentPage()
  }
  const app = await miniProgram.evaluate(() => ({
    mode: getApp().globalData.themeMode,
    theme: getApp().globalData.theme,
    system: wx.getSystemInfoSync().theme,
  }))
  const root = await page.$('.page-root')
  const record = Object.assign({ phase, at: new Date().toISOString(), page: page.path }, app, {
    rootClass: root ? await root.attribute('class') : '',
    storedMode: await miniProgram.evaluate(() => wx.getStorageSync('mi_theme_mode_v1')),
  })
  console.log(JSON.stringify(record))
  if (phase === 'after') {
    const data = await miniProgram.screenshot({})
    fs.writeFileSync(path.join(OUT, '14-restart-restore-dark.png'), Buffer.from(data, 'base64'))
  }
  fs.writeFileSync(path.join(LOG, 'restart-' + phase + '.json'), JSON.stringify(record, null, 2) + '\n')
  await miniProgram.disconnect()
}

main().catch((error) => { console.error('FAILED', error.message); process.exit(1) })
