// P3 原补充项五件 · 模拟器实测驱动（miniprogram-automator）
// 前置：微信开发者工具以隔离 AppID 测试副本启动：cli auto --project <临时副本> --auto-port 9420
// 运行：NODE_PATH=C:/Users/Cl/AppData/Local/Temp/mi-automator/node_modules node harness/drive.js
// 说明：主题用 getApp().setThemeMode('light'|'dark') 直接控制，保证浅深两态截图确定性。
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')

const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9420'
const OUT = path.resolve(__dirname, '../shots')
const LOG = path.resolve(__dirname, '../logs')
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(LOG, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const log = []
function record(name, extra) {
  log.push(Object.assign({ name, at: new Date().toISOString() }, extra))
  console.log(name, JSON.stringify(extra || {}))
}

async function shot(mp, name) {
  const file = path.join(OUT, name + '.png')
  const data = await mp.screenshot({})
  fs.writeFileSync(file, Buffer.from(data, 'base64'))
  record('screenshot:' + name, { file: path.relative(path.resolve(__dirname, '../..'), file).replace(/\\/g, '/') })
}

// callMethod 传输层不稳定（偶发 this.xxx is not a function / 异步悬挂），
// 统一改为 evaluate 内直接调用当前页面实例的方法。
async function callPage(mp, method, arg) {
  return mp.evaluate((m, a) => {
    const p = getCurrentPages()[getCurrentPages().length - 1]
    return a === undefined ? p[m]() : p[m](a)
  }, method, arg)
}

async function goto(mp, route, expect) {
  const page = await mp.reLaunch(route)
  await sleep(2000)
  const cur = await mp.currentPage()
  if (expect) assert(cur.path.indexOf(expect) >= 0, '导航未到达 ' + expect + '，当前 ' + cur.path)
  return cur
}

async function pageState(mp) {
  const page = await mp.currentPage()
  const root = await page.$('.page-root')
  return { page: page.path, rootClass: root ? await root.attribute('class') : '' }
}

async function waitFor(fn, ms, label) {
  const end = Date.now() + (ms || 15000)
  let last = null
  while (Date.now() < end) {
    last = await fn()
    if (last && last.ok) return last
    await sleep(500)
  }
  throw new Error('等待超时: ' + label + ' last=' + JSON.stringify(last))
}

async function setTheme(mp, mode) {
  await mp.evaluate((m) => getApp().setThemeMode(m), mode)
  await sleep(700)
}

async function scrollTo(mp, selector) {
  await mp.evaluate((sel) => new Promise((resolve) => {
    wx.pageScrollTo({ selector: sel, duration: 300, complete: () => resolve(true) })
  }), selector)
  await sleep(600)
}

async function main() {
  const mp = await automator.connect({ wsEndpoint: WS })
  record('connected', { ws: WS })

  // ---- 0. 清 saveFile（抓图前卫生要求） ----
  const cleaned = await mp.evaluate(() => new Promise((resolve) => {
    if (typeof wx.getSavedFileList !== 'function') return resolve({ removed: [], skipped: true })
    wx.getSavedFileList({
      success: (res) => {
        const files = (res.fileList || []).map((f) => f.filePath)
        if (!files.length) return resolve({ removed: [] })
        let left = files.length
        const removed = []
        files.forEach((fp) => wx.removeSavedFile({
          filePath: fp,
          complete: () => { removed.push(fp); if (--left === 0) resolve({ removed }) },
        }))
      },
      fail: () => resolve({ removed: [], fail: true }),
    })
  }))
  record('savefile-clean', cleaned)

  // ---- 1. 登录（统一登录引导 → 微信一键登录） ----
  let page = await mp.reLaunch('/pages/inventory/inventory')
  await sleep(2000)
  let auth = await page.data('authState')
  record('inventory-auth-initial', { auth })
  if (auth === 'signed-out') {
    // callMethod('onWechatLogin') 在 callMethod 传输层会悬挂，改为直接调用 app 登录接口（同一登录路径），
    // 完成后重进页面走 restore()。
    const loginRes = await mp.evaluate(() => Promise.race([
      getApp().loginWithWechat().then((r) => ({
        done: true,
        err: r && r.error && r.error.message,
        hasData: !!(r && r.data),
      })),
      new Promise((resolve) => setTimeout(() => resolve({ done: false, timeout: true }), 30000)),
    ]))
    record('login-direct', loginRes)
    assert(loginRes.done && loginRes.hasData && !loginRes.err, '登录失败: ' + JSON.stringify(loginRes))
    page = await goto(mp, '/pages/inventory/inventory', 'inventory')
    auth = await page.data('authState')
  }
  // 家庭兜底：无家庭则建一个（测试云环境）
  const householdReady = await waitFor(async () => {
    const s = await page.data('authState')
    const hh = await page.data('household')
    return { ok: s === 'ready' && !!(hh && hh.id), auth: s, household: hh }
  }, 15000, 'household')
  record('household', { id: householdReady.household && householdReady.household.id })

  // ---- 2. 造长名称物品（item-form 真实保存，走 create_stock_atomic 测试云 RPC） ----
  const LONG_NAME = '[TEST]release-expiry-20261123-超长名称回归验证用物品名称一二三四五六七八九十'
  page = await goto(mp, '/pages/item-form/item-form', 'item-form')
  const formAuth = await page.data('authState')
  assert(formAuth === 'ready', 'item-form authState=' + formAuth)
  await callPage(mp, 'onNameInput', { detail: { value: LONG_NAME } })
  const batchSet = await mp.evaluate(() => {
    const p = getCurrentPages().find((x) => x.route.indexOf('item-form') >= 0)
    const bf = p && p.selectComponent('#batchForm')
    if (!bf) return { ok: false }
    bf.setData({ expiryDate: '2027-06-30', quantity: '3', unit: '盒' })
    return { ok: true, values: bf.getValues() }
  })
  record('batch-form-preset', batchSet)
  await callPage(mp, 'onSaveTap')
  const saved = await waitFor(async () => ({ ok: !!(await page.data('saveComplete')) }), 20000, 'item save')
  record('long-item-saved', saved)
  await sleep(2500) // 等 backAfter 跳回

  // ---- 3. 库存两态截图：长名称卡片两行截断 ----
  page = await goto(mp, '/pages/inventory/inventory', 'inventory')
  const invItems = await mp.evaluate(() => {
    const p = getCurrentPages().find((x) => x.route.indexOf('inventory') >= 0)
    const hit = (p.data.visibleItems || []).find((it) => it.name.indexOf('[TEST]release-expiry') === 0)
    return { ok: !!hit, id: hit && hit.id, name: hit && hit.name, count: (p.data.visibleItems || []).length }
  })
  record('inventory-long-item', invItems)
  assert(invItems.ok, '库存列表未找到长名称物品')
  await setTheme(mp, 'light')
  await shot(mp, '01-inventory-longname-light')
  await setTheme(mp, 'dark')
  await shot(mp, '02-inventory-longname-dark')

  // ---- 4. 详情全名展示（两态） ----
  page = await goto(mp, '/pages/item/item?id=' + encodeURIComponent(invItems.id), '/item/item')
  const detailState = await waitFor(async () => ({ ok: (await page.data('loadState')) === 'ready', s: await page.data('loadState') }), 15000, 'detail load')
  record('detail-loaded', detailState)
  const detailName = await page.data('item.name')
  assert(detailName === LONG_NAME, '详情名称不完整: ' + detailName)
  await setTheme(mp, 'light')
  await shot(mp, '03-item-detail-fullname-light')
  await setTheme(mp, 'dark')
  await shot(mp, '04-item-detail-fullname-dark')

  // ---- 5. 批次排序：补三个不同到期日批次 → 断言升序 + 口径说明可见 ----
  const dates = ['2027-01-15', '2026-06-01', '2026-12-03']
  for (const d of dates) {
    await callPage(mp, 'toggleAddBatch')
    await sleep(600)
    const preset = await mp.evaluate((date) => {
      const p = getCurrentPages().find((x) => x.route.indexOf('/item/item') >= 0)
      const bf = p && p.selectComponent('#addBatchForm')
      if (!bf) return { ok: false }
      bf.setData({ expiryDate: date, quantity: '1', unit: '盒' })
      return { ok: true, values: bf.getValues() }
    }, d)
    assert(preset.ok && preset.values.data && preset.values.data.expiry_date === d, '批次表单预置失败 ' + d)
    await callPage(mp, 'saveNewBatch')
    await waitFor(async () => {
      const n = (await page.data('activeBatches')).length
      return { ok: n >= dates.indexOf(d) + 2, n }
    }, 20000, 'batch ' + d)
    await sleep(800)
  }
  const order = await mp.evaluate(() => {
    const p = getCurrentPages().find((x) => x.route.indexOf('/item/item') >= 0)
    return {
      active: p.data.activeBatches.map((b) => b.displayExpiry),
      addingBatch: p.data.addingBatch,
    }
  })
  const sortedOk = order.active.every((d, i) => i === 0 || order.active[i - 1] <= d)
  record('batch-sort-order', { active: order.active, sortedOk })
  assert(sortedOk, '在库批次未按实际到期日升序: ' + order.active.join(','))
  await scrollTo(mp, '#item-batches')
  await setTheme(mp, 'light')
  await shot(mp, '05-batch-sort-note-light')
  await setTheme(mp, 'dark')
  await shot(mp, '06-batch-sort-note-dark')

  // ---- 6. 批次操作：mock 确认弹窗 → 开封 → 成功 toast 截图 ----
  await mp.mockWxMethod('showModal', { confirm: true, cancel: false, errMsg: 'showModal:ok' })
  const firstBatchId = (await page.data('activeBatches'))[0].id
  await callPage(mp, 'markOpened', { currentTarget: { dataset: { id: String(firstBatchId) } } })
  await sleep(1200)
  await shot(mp, '07-batch-opened-toast-light')
  const openedState = await waitFor(async () => {
    const b = (await page.data('activeBatches')).find((x) => String(x.id) === String(firstBatchId))
    return { ok: b && b.isOpened, opened: b && b.isOpened }
  }, 15000, 'mark opened')
  record('batch-opened', openedState)
  await mp.restoreWxMethod('showModal')

  // ---- 7. 组件一致性：批次移入回收站 → 回收站页 btn-danger 统一按钮（两态） ----
  await mp.mockWxMethod('showActionSheet', { tapIndex: 1, errMsg: 'showActionSheet:ok' })
  await mp.mockWxMethod('showModal', { confirm: true, cancel: false, errMsg: 'showModal:ok' })
  await callPage(mp, 'onBatchTap', { currentTarget: { dataset: { id: String(firstBatchId) } } })
  await sleep(1500)
  await mp.restoreWxMethod('showActionSheet')
  await mp.restoreWxMethod('showModal')
  const afterDelete = await waitFor(async () => {
    const n = (await page.data('activeBatches')).length
    return { ok: n === 3, n }
  }, 20000, 'batch delete')
  record('batch-to-trash', afterDelete)

  page = await goto(mp, '/pages/trash/trash', 'trash')
  const trashState = await waitFor(async () => ({ ok: (await page.data('contentState')) === 'ready', s: await page.data('contentState') }), 15000, 'trash load')
  record('trash-loaded', trashState)
  await setTheme(mp, 'light')
  await shot(mp, '08-trash-danger-buttons-light')
  await setTheme(mp, 'dark')
  await shot(mp, '09-trash-danger-buttons-dark')

  // ---- 8. 未登录导航：清会话 → 统一登录引导（含功能说明行）两态 ----
  await mp.evaluate(() => {
    wx.clearStorageSync()
    getApp().resetSession()
    return true
  })
  await sleep(500)
  page = await goto(mp, '/pages/inventory/inventory', 'inventory')
  const signedOut = await waitFor(async () => ({ ok: (await page.data('authState')) === 'signed-out', s: await page.data('authState') }), 15000, 'signed-out')
  record('inventory-signed-out', signedOut)
  await setTheme(mp, 'light')
  await shot(mp, '10-inventory-signedout-unlock-light')
  await setTheme(mp, 'dark')
  await shot(mp, '11-inventory-signedout-unlock-dark')

  page = await goto(mp, '/pages/trash/trash', 'trash')
  const trashOut = await waitFor(async () => ({ ok: (await page.data('authState')) === 'signed-out', s: await page.data('authState') }), 15000, 'trash signed-out')
  record('trash-signed-out', trashOut)
  await shot(mp, '12-trash-signedout-unlock-light')

  await setTheme(mp, 'light') // 收尾：回到默认观感
  fs.writeFileSync(path.join(LOG, 'scenario-log.json'), JSON.stringify(log, null, 2))
  record('done', { shots: fs.readdirSync(OUT).length })
  await mp.disconnect()
}

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT: ' + msg)
}

main().catch((e) => {
  console.error('FAIL=' + (e && e.message))
  fs.writeFileSync(path.join(LOG, 'scenario-log.json'), JSON.stringify(log, null, 2))
  process.exitCode = 1
})
