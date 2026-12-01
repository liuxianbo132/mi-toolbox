// 场景 2/3/4 真实 onThemeChange 联动观察（不 mock 系统外观）
// 运行：NODE_PATH=<miniprogram-automator 与 pngjs 的 node_modules> node harness/live-monitor.js
//
// 做法：在 appservice 里额外注册一个 wx.onThemeChange 观察者（只记录事件，不改变应用行为），
// 每 250ms 轮询 wx.getSystemInfoSync().theme；一旦系统外观变化（owner 手动切模拟器外观），
// 等应用重绘后抓图、采样像素、读取根节点 class，并按阶段推进设置页的主题选择：
//   第 1 次变化：模式=浅色 → 场景 2；
//   第 2、3 次变化：模式=跟随系统 → 场景 3 双向；
//   第 4 次及以后：模式=深色 → 场景 4（手动锁定）。
// 最多运行 25 分钟，任何阶段都可中止并输出已有记录。
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')
let PNG = null
try { PNG = require('pngjs').PNG } catch (error) { PNG = null }

const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9437'
const OUT = path.resolve(__dirname, '../shots/live')
const LOG = path.resolve(__dirname, '../logs')
const MAX_MS = Number(process.env.LIVE_MAX_MS || 25 * 60 * 1000)
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(LOG, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const records = []
let seq = 0

function log(entry) {
  records.push(Object.assign({ at: new Date().toISOString() }, entry))
  console.log(JSON.stringify(entry))
  fs.writeFileSync(path.join(LOG, 'live-events.json'), JSON.stringify(records, null, 2) + '\n')
}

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
    return { nav: hex(0.02, 0.105), page: hex(0.02, 0.4), card: hex(0.5, 0.62), tab: hex(0.09, 0.905), bottom: hex(0.02, 0.985) }
  } catch (error) {
    return null
  }
}

async function shot(mp, name) {
  seq += 1
  const file = path.join(OUT, String(seq).padStart(2, '0') + '-' + name + '.png')
  const data = await mp.screenshot({})
  fs.writeFileSync(file, Buffer.from(data, 'base64'))
  return { file: path.relative(path.resolve(__dirname, '../..'), file).replace(/\\/g, '/'), pixels: sample(file) }
}

async function snapshot(mp) {
  return mp.evaluate(() => ({
    mode: getApp().globalData.themeMode,
    theme: getApp().globalData.theme,
    sys: wx.getSystemInfoSync().theme,
    stored: wx.getStorageSync('mi_theme_mode_v1'),
    events: (globalThis.__themeEvents || []).slice(-6),
    page: getCurrentPages().length ? getCurrentPages()[getCurrentPages().length - 1].route : '',
  }))
}

async function rootClass(mp) {
  const page = await mp.currentPage()
  const root = await page.$('.page-root')
  return root ? await root.attribute('class') : ''
}

async function setModeByTap(mp, label) {
  const page = await mp.currentPage()
  if (page.path !== 'pages/profile/profile') {
    await mp.reLaunch('/pages/profile/profile')
    await sleep(1200)
  }
  const options = await (await mp.currentPage()).$$('.theme-option')
  for (const option of options) {
    if ((await option.text()) === label) {
      await option.tap()
      await sleep(600)
      return true
    }
  }
  throw new Error('未找到主题分段: ' + label)
}

async function recordTransition(mp, name, info) {
  const state = await snapshot(mp)
  const cls = await rootClass(mp)
  const image = await shot(mp, name)
  log(Object.assign({ kind: 'transition', name, rootClass: cls }, state, image))
  return state
}

async function main() {
  const mp = await automator.connect({ wsEndpoint: WS })
  await sleep(1000)

  // 只做观测：注册第二个 onThemeChange 监听器，把原生事件记到 appservice 全局数组
  await mp.evaluate(() => {
    if (!globalThis.__themeEvents) {
      globalThis.__themeEvents = []
      wx.onThemeChange((event) => {
        globalThis.__themeEvents.push({ theme: event && event.theme, at: Date.now() })
      })
    }
  })

  await mp.reLaunch('/pages/profile/profile')
  await sleep(1500)
  const initial = await snapshot(mp)
  log(Object.assign({ kind: 'start', name: 'start', rootClass: await rootClass(mp) }, initial))
  log(Object.assign({ kind: 'start-shot', name: 'start' }, await shot(mp, 'start')))

  // 立即进入场景 2 的前置条件：强制浅色
  await setModeByTap(mp, '浅色')
  log(Object.assign({ kind: 'set-mode', name: 'forced-light', rootClass: await rootClass(mp) }, await snapshot(mp)))
  log(Object.assign({ kind: 'set-mode-shot', name: 'forced-light' }, await shot(mp, 'forced-light-baseline')))

  let lastSys = initial.sys
  let transitionIndex = 0
  const begin = Date.now()
  let lastLogged = ''

  while (Date.now() - begin < MAX_MS) {
    let snap
    try {
      snap = await snapshot(mp)
    } catch (error) {
      log({ kind: 'error', message: error.message })
      await sleep(2000)
      continue
    }
    if (snap.sys !== lastSys) {
      const from = lastSys
      lastSys = snap.sys
      transitionIndex += 1
      await sleep(700)
      const after = await recordTransition(mp, 'system-' + from + '-to-' + snap.sys, { from, to: snap.sys, transitionIndex })

      if (transitionIndex === 1) {
        // 场景 2：系统已深色、仍是强制浅色 → 再抓一个业务页
        await mp.switchTab('/pages/inventory/inventory')
        await sleep(800)
        const businessState = await snapshot(mp)
        const businessImage = await shot(mp, 'forced-light-inventory')
        log(Object.assign({ kind: 'business-page-shot', name: 'forced-light-inventory', rootClass: await rootClass(mp) }, businessState, businessImage))
        // 用应用自身的 setThemeMode 切到跟随系统（此刻系统为深色），省去回设置页点按的 2 秒，避免错过下一次切换
        await mp.evaluate(() => getApp().setThemeMode('system'))
        await sleep(500)
        log(Object.assign({ kind: 'set-mode', name: 'follow-system', rootClass: await rootClass(mp) }, await snapshot(mp)))
        await mp.switchTab('/pages/profile/profile')
        await sleep(800)
        log(Object.assign({ kind: 'set-mode-shot', name: 'follow-system' }, await shot(mp, 'follow-system-dark')))
      } else if (transitionIndex === 3) {
        // 场景 3 已覆盖双向，切手动深色，准备场景 4
        await mp.evaluate(() => getApp().setThemeMode('dark'))
        await sleep(500)
        log(Object.assign({ kind: 'set-mode', name: 'manual-dark', rootClass: await rootClass(mp) }, await snapshot(mp)))
        log(Object.assign({ kind: 'set-mode-shot', name: 'manual-dark' }, await shot(mp, 'manual-dark-baseline')))
      }
      continue
    }
    if (snap.events.length && snap.events.length !== lastLogged) {
      lastLogged = snap.events.length
      log(Object.assign({ kind: 'native-event', rootClass: await rootClass(mp) }, snap))
    }
    await sleep(250)
  }

  log({ kind: 'end', transitions: transitionIndex, ms: Date.now() - begin })
  await mp.disconnect()
}

main().then(() => process.exit(0)).catch((error) => {
  log({ kind: 'fatal', message: error && error.message })
  process.exit(1)
})
