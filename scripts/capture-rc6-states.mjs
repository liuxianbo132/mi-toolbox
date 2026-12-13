// RC6 补图脚本：滚动到底部 + 关键状态（筛选抽屉/未登录/错误态）
// 用法：node scripts/capture-rc6-states.mjs <automatorPort> <outDir> [theme=light] [size=normal] [itemId=1]
// 依赖：模拟器由 build-mini.mjs 生成并已连接隔离后端；未连接后端时只能拍未登录/错误态。
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
const require = createRequire(import.meta.url)
const automator = require('miniprogram-automator')

// planItem 与 item 分开：详情页看长名称样本，计划表单必须用在库的药品，否则会显示「该药品已不在可用库存中」
const [port, out, theme = 'light', size = 'normal', item = '1', planItem = item] = process.argv.slice(2)
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function main() {
  if (!/^\d{4,5}$/.test(port || '')) throw new Error('usage: capture-rc6-states.mjs <port> <outDir> [light|dark] [normal|large] [itemId]')
  if (!out) throw new Error('usage: capture-rc6-states.mjs <port> <outDir>')
  if (!['light', 'dark'].includes(theme) || !['normal', 'large'].includes(size)) throw new Error('theme/size invalid')
  if (fs.existsSync(out)) throw new Error('output directory must be new: ' + out)
  fs.mkdirSync(out, { recursive: true })

  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + port })
  const log = []
  const shot = async name => {
    const img = await mp.screenshot({})
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(img, 'base64'))
    log.push({ name, ok: true })
    console.log(name, 'saved')
  }
  const goto = async (route, query = '') => {
    await mp.evaluate(r => new Promise(resolve => wx.reLaunch({ url: '/' + r, complete: resolve })), route + query)
    await sleep(1200)
  }
  const toBottom = async () => {
    await mp.evaluate(() => new Promise(resolve => wx.pageScrollTo({ scrollTop: 999999, duration: 0, complete: resolve })))
    await sleep(450)
  }
  const safe = async (name, fn) => {
    try { await fn() } catch (err) { log.push({ name, ok: false, error: String(err.message || err).slice(0, 120) }); console.error(name, 'FAILED', log.at(-1).error) }
  }

  try {
    await mp.evaluate((mode, large) => { getApp().setThemeMode(mode); getApp().setLargeText(large) }, theme, size === 'large')

    // 1. 长页面滚到底部
    await safe('item-bottom', async () => {
      await goto('pages/item/item', '?id=' + item)
      // 目标 id 可能刚好是已软删除的物品：此时页面是空态，不能当成详情页存证
      const state = await mp.evaluate(() => { const p = getCurrentPages()[getCurrentPages().length - 1]; return p && p.data ? p.data.loadState : 'unknown' })
      if (state !== 'ready') throw new Error('item page loadState=' + state + ' for id ' + item + ' (pass an active item id)')
      await toBottom()
      await shot('item-bottom')
    })
    await safe('plan-form-bottom', async () => { await goto('pages/plan-form/plan-form', '?item_id=' + planItem); await toBottom(); await shot('plan-form-bottom') })
    await safe('profile-bottom', async () => { await goto('pages/profile/profile'); await toBottom(); await shot('profile-bottom') })
    await safe('item-form-bottom', async () => { await goto('pages/item-form/item-form'); await toBottom(); await shot('item-form-bottom') })

    // 2. 库存筛选抽屉
    await safe('inventory-filter', async () => {
      await goto('pages/inventory/inventory')
      const el = await mp.currentPage().then(p => p.$('.inv-filter'))
      if (el) await el.tap()
      else await mp.evaluate(() => getCurrentPages()[getCurrentPages().length-1].setData({ filtersOpen: true }))
      await sleep(600)
      await shot('inventory-filters')
    })

    // 3. 回收站非空态（有数据时才有意义）
    await safe('trash-nonempty', async () => { await goto('pages/trash/trash'); await shot('trash-nonempty') })

    // 4. 错误态：用页面自身错误分支渲染，不改后端
    await safe('trash-error', async () => {
      await goto('pages/trash/trash')
      await mp.evaluate(() => { const p = getCurrentPages()[getCurrentPages().length-1]; if (p) p.setData({ contentState: 'error', authState: 'ready' }) })
      await sleep(400)
      await shot('trash-error')
    })

    // 5. 未登录态：清本地会话后进「我的」
    await safe('login-panel', async () => {
      await mp.evaluate(() => new Promise(resolve => wx.clearStorage({ complete: resolve })))
      await goto('pages/profile/profile')
      await sleep(900)
      await shot('login-panel')
    })
  } finally {
    const initial = await mp.evaluate(() => ({ theme: getApp().getThemeMode(), large: getApp().globalData.largeText })).catch(() => null)
    if (initial) await mp.evaluate((mode, large) => { getApp().setThemeMode(mode); getApp().setLargeText(large) }, initial.theme, initial.large).catch(() => {})
    fs.writeFileSync(path.join(out, 'states.json'), JSON.stringify({ at: new Date(), theme, size, item, results: log }, null, 2))
    mp.disconnect()
  }
  const failed = log.filter(r => !r.ok)
  if (failed.length) { console.error('FAILED ' + failed.length + '/' + log.length); process.exitCode = 1 }
}

main().catch(err => { console.error(err.message); process.exitCode = 1 })
