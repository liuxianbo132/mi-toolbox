// P3 补充：未登录导航证据（登录成功后的其余截图见 drive.js run4 日志）
// 运行：NODE_PATH=C:/Users/Cl/AppData/Local/Temp/mi-automator/node_modules node harness/run-signedout.js
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')

const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9420'
const OUT = path.resolve(__dirname, '../shots')
const LOG = path.resolve(__dirname, '../logs')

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

async function goto(mp, route, expect) {
  await mp.reLaunch(route)
  await sleep(2000)
  const page = await mp.currentPage()
  if (expect) assert(page.path.indexOf(expect) >= 0, '导航未到达 ' + expect + '，当前 ' + page.path)
  return page
}

async function callPage(mp, method, arg) {
  return mp.evaluate((m, a) => {
    const p = getCurrentPages()[getCurrentPages().length - 1]
    return a === undefined ? p[m]() : p[m](a)
  }, method, arg)
}

async function setTheme(mp, mode) {
  await mp.evaluate((m) => getApp().setThemeMode(m), mode)
  await sleep(700)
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

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT: ' + msg)
}

async function main() {
  const mp = await automator.connect({ wsEndpoint: WS })
  record('connected', { ws: WS })

  // ---- 未登录导航：profile 页正式退出登录（cloud.auth.signOut） ----
  let page = await goto(mp, '/pages/profile/profile', 'profile')
  let auth = await page.data('authState')
  if (auth !== 'ready') {
    // 上一轮 clearStorageSync 清掉了凭据：先重新登录（与登录引导同一接口）
    record('re-login-needed', { auth })
    const loginRes = await mp.evaluate(() => Promise.race([
      getApp().loginWithWechat().then((r) => ({
        done: true, err: r && r.error && r.error.message, hasData: !!(r && r.data),
      })),
      new Promise((resolve) => setTimeout(() => resolve({ done: false, timeout: true }), 30000)),
    ]))
    record('login-direct', loginRes)
    assert(loginRes.done && loginRes.hasData && !loginRes.err, '登录失败: ' + JSON.stringify(loginRes))
    page = await goto(mp, '/pages/profile/profile', 'profile')
    auth = await page.data('authState')
  }
  record('profile-auth', { auth })
  assert(auth === 'signed-in' || auth === 'ready', '需先登录态才能退出，当前 ' + auth)
  await callPage(mp, 'signOut')
  const outDone = await waitFor(async () => ({ ok: (await page.data('authState')) === 'signed-out' }), 15000, 'signOut')
  record('sign-out', outDone)

  // ---- 库存页未登录：统一登录引导 + 功能说明行（两态） ----
  page = await goto(mp, '/pages/inventory/inventory', 'inventory')
  const signedOut = await waitFor(async () => ({ ok: (await page.data('authState')) === 'signed-out' }), 15000, 'inventory signed-out')
  record('inventory-signed-out', signedOut)
  await setTheme(mp, 'light')
  await shot(mp, '10-inventory-signedout-unlock-light')
  await setTheme(mp, 'dark')
  await shot(mp, '11-inventory-signedout-unlock-dark')

  // ---- 回收站未登录：并入统一登录引导（原为纯文本提示） ----
  page = await goto(mp, '/pages/trash/trash', 'trash')
  const trashOut = await waitFor(async () => ({ ok: (await page.data('authState')) === 'signed-out' }), 15000, 'trash signed-out')
  record('trash-signed-out', trashOut)
  await shot(mp, '12-trash-signedout-unlock-light')

  await setTheme(mp, 'light')
  fs.writeFileSync(path.join(LOG, 'signedout-log.json'), JSON.stringify(log, null, 2))
  record('done', {})
  await mp.disconnect()
}

main().catch((e) => {
  console.error('FAIL=' + (e && e.message))
  fs.writeFileSync(path.join(LOG, 'signedout-log.json'), JSON.stringify(log, null, 2))
  process.exitCode = 1
})
