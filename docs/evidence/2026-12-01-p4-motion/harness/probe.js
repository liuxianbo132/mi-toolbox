// V3.1 P4 动效 + 减少动效探针（miniprogram-automator / DevTools 9445）
// 运行：NODE_PATH=C:/Users/Cl/AppData/Local/Temp/mi-automator/node_modules node probe.js
// 探针：通过 Windows SPI_SETCLIENTAREAANIMATION 切换「显示动画」，Chromium WebView 将其映射为
// prefers-reduced-motion；测试副本在依从性页加了红/绿探针块，读计算样式+截图双重验证。
// 只读注入页面展示数据，不访问生产/测试数据库；探针规则仅存在于测试副本。
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const automator = require('miniprogram-automator')

const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9445'
const OUT = path.resolve(__dirname, '../shots')
const LOG = path.resolve(__dirname, '../logs')
const TOGGLE = path.join(__dirname, 'motion_toggle.py')
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(LOG, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const records = []
function record(name, extra) {
  const row = Object.assign({ name, at: new Date().toISOString() }, extra || {})
  records.push(row)
  console.log(name, JSON.stringify(extra || {}))
}
async function shot(mp, name) {
  const file = path.join(OUT, name + '.png')
  await mp.screenshot({ path: file })
  record('shot:' + name, { file: path.relative(path.resolve(__dirname, '../..'), file).replace(/\\/g, '/') })
}
function getMotionFlag() {
  return execFileSync('python', [TOGGLE, 'get'], { encoding: 'utf8' }).trim()
}
function setReduced(reduce) {
  const out = execFileSync('python', [TOGGLE, reduce ? 'off' : 'on'], { encoding: 'utf8' }).trim()
  record('OS animation flag', { reduce, windows: out, verified: getMotionFlag() })
}

async function clearSavedFiles(mp) {
  const result = await mp.evaluate(() => {
    const list = wx.getSavedFileList ? wx.getSavedFileList() : { fileList: [] }
    const files = (list && list.fileList) || []
    const removed = []
    files.forEach((f) => {
      try { wx.removeSavedFile({ filePath: f.filePath }); removed.push(f.filePath) } catch (e) {}
    })
    return { total: files.length, removed }
  })
  record('saveFiles cleared', result)
}

async function setTheme(mp, mode) {
  await mp.evaluate((value) => {
    wx.setStorageSync('mi_theme_mode_v1', value)
    const app = getApp()
    if (app && app.initTheme) app.initTheme()
  }, mode)
  await sleep(200)
}

async function openAdherence(mp, motionClass) {
  await mp.reLaunch('/pages/adherence/adherence')
  await sleep(1800)
  const page = await mp.currentPage()
  await page.setData({
    authState: 'ready', loading: false, loadError: '', range: 'month',
    hasRate: true, rateText: '82', taken: 41, missed: 9, pending: 3, chartScroll: true,
    chart: Array.from({ length: 7 }, (_, i) => ({
      key: '2026-11-2' + (4 + i), label: '11/' + (24 + i),
      summary: (60 + i * 5) + '%', barH: 120 + i * 10,
    })),
    missedList: [
      { id: 'm1', dateText: '11-30', timeText: '08:00', name: '维生素 D' },
      { id: 'm2', dateText: '11-29', timeText: '20:00', name: '阿托伐他汀' },
      { id: 'm3', dateText: '11-28', timeText: '08:00', name: '氨氯地平' },
    ],
    motionClass: motionClass || '',
  })
  await sleep(250)
  return page
}

async function sampleStyles(mp) {
  const page = await mp.currentPage()
  const probe = await page.$('.motion-probe')
  const bar = await page.$('.bar')
  const ring = await page.$('.rate-ring')
  const row = await page.$('.missed-row')
  const root = await page.$('.page-root')
  return {
    page: page.path,
    probeBg: probe ? await probe.style('background-color') : null,
    barAnimation: bar ? await bar.style('animation-name') : null,
    ringTransition: ring ? await ring.style('transition-duration') : null,
    rowAnimation: row ? await row.style('animation-name') : null,
    rootClass: root ? await root.attribute('class') : null,
  }
}

async function main() {
  const original = getMotionFlag()
  record('OS animation flag original', { value: original })
  const mp = await automator.connect({ wsEndpoint: WS })
  try {
    const appId = await mp.evaluate(() => wx.getAccountInfoSync().miniProgram.appId)
    record('AppID', { appId })
    await clearSavedFiles(mp)

    // ---- A. 常规动效（浅色）----
    await setTheme(mp, 'light')
    await setReduced(false)
    await mp.evaluate(() => wx.removeStorageSync('mi_reduced_motion'))
    let page = await openAdherence(mp, '')
    record('A 常规动效 浅色', await sampleStyles(mp))
    await shot(mp, '01-motion-normal-light')

    // 圆环数值步进：从 39 步进到 82，抽样中间态
    await mp.evaluate(() => { const p = getCurrentPages().slice(-1)[0]; p.shownRate = 39 })
    await mp.evaluate(() => { const p = getCurrentPages().slice(-1)[0]; p.applyRate(82) })
    const samples = []
    for (let i = 0; i < 4; i++) {
      await sleep(70)
      samples.push({ t: (i + 1) * 70, value: await page.data('rateText') })
    }
    record('A 圆环步进抽样 39→82', { samples })
    await shot(mp, '02-rate-final-light')

    // ---- B. WXSS 媒体查询降级（浅色）----
    await setReduced(true)
    page = await openAdherence(mp, '')
    record('B prefers-reduced-motion 浅色', await sampleStyles(mp))
    await shot(mp, '03-reduced-motion-media-light')

    // ---- C. JS 存储兜底（先恢复动画，再用开关）----
    await setReduced(false)
    await mp.evaluate(() => wx.setStorageSync('mi_reduced_motion', true))
    page = await openAdherence(mp, 'motion-off')
    record('C storage 兜底 浅色', await sampleStyles(mp))
    await mp.evaluate(() => { const p = getCurrentPages().slice(-1)[0]; p.shownRate = 39 })
    await mp.evaluate(() => { const p = getCurrentPages().slice(-1)[0]; p.applyRate(82) })
    const immediate = await page.data('rateText')
    record('C 存储兜底步进抑制', { immediateRateText: immediate })
    await shot(mp, '04-reduced-motion-storage-light')
    await mp.evaluate(() => wx.removeStorageSync('mi_reduced_motion'))

    // ---- D. 深色两态 ----
    await setTheme(mp, 'dark')
    page = await openAdherence(mp, '')
    record('D 常规动效 深色', await sampleStyles(mp))
    await shot(mp, '05-motion-normal-dark')
    await setReduced(true)
    page = await openAdherence(mp, '')
    record('D prefers-reduced-motion 深色', await sampleStyles(mp))
    await shot(mp, '06-reduced-motion-media-dark')
    await setReduced(false)
    await mp.evaluate(() => wx.setStorageSync('mi_reduced_motion', true))
    page = await openAdherence(mp, 'motion-off')
    record('D storage 兜底 深色', await sampleStyles(mp))
    await shot(mp, '07-reduced-motion-storage-dark')
    await mp.evaluate(() => wx.removeStorageSync('mi_reduced_motion'))

    await mp.evaluate(() => {
      wx.setStorageSync('mi_theme_mode_v1', 'system')
      wx.removeStorageSync('mi_reduced_motion')
    })
  } finally {
    if (original === 'true') setReduced(false)
    else if (original === 'false') setReduced(true)
    try { await mp.disconnect() } catch (_) {}
    fs.writeFileSync(path.join(LOG, 'probe-log.json'), JSON.stringify(records, null, 2) + '\n')
  }
  console.log('done: ' + records.length + ' records')
}

main().catch((error) => {
  console.error('FAILED', error)
  process.exit(1)
})
