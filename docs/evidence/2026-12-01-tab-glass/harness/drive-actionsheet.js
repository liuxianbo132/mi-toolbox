// 尾次执行：深色玻璃下打开扫码 ActionSheet（原生弹层，tab 仍在渲染树中），补齐弹层证据。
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
    return { tabMat: hex(0.1, 0.905), tabRight: hex(0.88, 0.955), gutter: hex(0.02, 0.905), pageBg: hex(0.02, 0.6) }
  } catch (error) {
    return null
  }
}

function log(entry) {
  records.push(Object.assign({ at: new Date().toISOString() }, entry))
  fs.writeFileSync(LOG_FILE, JSON.stringify(records, null, 2) + '\n')
  console.log(JSON.stringify(entry))
}

async function main() {
  const mp = await automator.connect({ wsEndpoint: WS })
  await mp.reLaunch('/pages/home/home')
  await sleep(1800)
  await mp.evaluate((m) => { getApp().setThemeMode(m) }, 'dark')
  await sleep(700)
  const st = await mp.evaluate(() => {
    const pages = getCurrentPages()
    const tabBar = pages[pages.length - 1].getTabBar()
    tabBar.scanmenu()
    return { material: tabBar.data.material, materialReason: tabBar.data.materialReason }
  })
  await sleep(1100)
  const name = '26-dark-scan-actionsheet'
  const file = path.join(OUT, name + '.png')
  const data = await mp.screenshot({})
  fs.writeFileSync(file, Buffer.from(data, 'base64'))
  log(Object.assign({ name, file: name + '.png', pixels: sample(file) }, st))
  await mp.disconnect()
  console.log('done')
}

main().catch((error) => { console.error('FAILED', error); process.exit(1) })
