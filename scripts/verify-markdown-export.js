// 纯 JS Markdown 摘要导出专项自测：空库存 / 临期与过期分组 / 分类与位置分组 / 用药计划表 / 特殊字符转义 / Profile 入口接线
// 运行：node scripts/verify-markdown-export.js
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')
const { compileFunction } = require('node:vm')

function load(file, cloud, wx = {}, session = { data: null, error: null }) {
  const absolute = path.resolve(__dirname, '..', file)
  const resolve = createRequire(absolute)
  const module = { exports: {} }
  let page
  const execute = compileFunction(fs.readFileSync(absolute, 'utf8'), ['require', 'module', 'Page', 'wx', 'getApp'])
  execute(
    (request) => {
      if (request.endsWith('/cloud')) return { cloud }
      if (request.endsWith('/export')) return load('utils/export.js', cloud, wx, session)
      return resolve(request)
    },
    module,
    (definition) => { page = definition },
    wx,
    () => ({ globalData: {}, ensureSession: async () => session }),
  )
  if (!page) return module.exports
  page.setData = function (values, callback) {
    for (const [key, value] of Object.entries(values)) {
      const [parent, child] = key.split('.')
      if (child) this.data[parent][child] = value
      else this.data[key] = value
    }
    if (callback) callback()
  }
  return page
}

function mockDb(tables) {
  const calls = []
  return {
    calls,
    from(table) {
      const call = { table, filters: [], fields: '' }
      calls.push(call)
      return {
        select(fields) { call.fields = fields; return this },
        eq(...args) { call.filters.push(args); return this },
        order() { return this },
        limit() { return this },
        range(from, to) { call.range = [from, to]; return this },
        then(resolve, reject) {
          const rows = tables[table] || []
          const [from, to] = call.range || [0, rows.length - 1]
          return Promise.resolve({ data: rows.slice(from, to + 1) }).then(resolve, reject)
        },
      }
    },
  }
}

async function main() {
  const fixedNow = new Date(2026, 11, 29, 16, 0, 0) // 2026-12-29
  const exportMod = load('utils/export.js', { database: mockDb({}) })

  // 1. 空库存与空计划
  const emptyMd = exportMod.buildFamilyMarkdown(
    { items: [], batches: [], locations: [], medication_plans: [], members: [] },
    { now: fixedNow, householdName: '示例小家' },
  )
  assert.match(emptyMd, /# 小咪掌家记 · 家庭库存与用药摘要（示例小家）/)
  assert.match(emptyMd, /导出日期：2026-12-29/)
  assert.match(emptyMd, /还没有登记在库物品和进行中的用药计划/)
  assert.match(emptyMd, /当前没有已过期物品。/)
  assert.match(emptyMd, /当前没有临期物品。/)
  assert.match(emptyMd, /当前暂无在库物品。/)
  assert.match(emptyMd, /当前没有进行中的用药计划。/)
  console.log('PASS empty_inventory_and_plans')

  // 2. 临期/过期分级（含药品 90 天阈值与开封后 pao_days 生效）+ 分类/位置分组 + 用药计划表
  const richSnapshot = {
    locations: [
      { id: 1, name: '冰箱冷藏' },
      { id: 2, name: '客厅药箱' },
    ],
    members: [
      { id: 11, nickname: '妈妈', left_at: null },
    ],
    items: [
      { id: 101, name: '巴氏鲜牛奶', category: 'food', brand: '示例牧场', spec: '950ml', unit: '瓶', barcode: '6901234567890', pao_days: 3, is_deleted: false },
      { id: 102, name: '全麦吐司', category: 'food', brand: '示例烘焙', spec: '400g', unit: '袋', barcode: null, pao_days: null, is_deleted: false },
      { id: 103, name: '布洛芬缓释胶囊', category: 'medicine', brand: '示例药业', spec: '0.3g*20粒', unit: '盒', barcode: '6912345678901', pao_days: null, is_deleted: false },
      { id: 104, name: '抽纸', category: 'daily', brand: '示例洁柔', spec: '120抽', unit: '包', barcode: null, pao_days: null, is_deleted: false },
      { id: 105, name: '已停用感冒药', category: 'medicine', unit: '盒', is_deleted: true },
    ],
    batches: [
      // 已过期 2 天
      { id: 1, item_id: 102, quantity: 1, unit: '袋', expiry_date: '2026-12-27', opened_at: null, location_id: 1, status: 'active', is_deleted: false },
      // 开封 2026-12-28 + pao_days 3 => 2026-12-30（1 天后到期，属于临期）
      { id: 2, item_id: 101, quantity: 1, unit: '瓶', expiry_date: '2027-01-15', opened_at: '2026-12-28T08:00:00+08:00', location_id: 1, status: 'active', is_deleted: false },
      // 药品距到期 30 天（<= 90 天 warn 阈值，应归入临期）
      { id: 3, item_id: 103, quantity: 2, unit: '盒', expiry_date: '2027-01-28', opened_at: null, location_id: 2, status: 'active', is_deleted: false },
      // 无到期日 + 未指定位置
      { id: 4, item_id: 104, quantity: 4, unit: '包', expiry_date: null, opened_at: null, location_id: null, status: 'active', is_deleted: false },
      // 已用完批次（不应计入在库或过期）
      { id: 5, item_id: 102, quantity: 1, unit: '袋', expiry_date: '2026-01-01', opened_at: null, location_id: 1, status: 'used', is_deleted: false },
    ],
    medication_plans: [
      { id: 21, item_id: 103, member_id: 11, times: ['08:00', '20:00'], freq: 'daily', start_date: '2026-12-28', end_date: '2027-01-05', status: 'active', spec: '0.3g', dose_amount: '1', dose_unit: '粒' },
      { id: 22, item_id: 105, member_id: 11, times: ['09:00'], freq: 'alternate_day', start_date: '2026-11-01', end_date: '2026-11-10', status: 'finished' },
    ],
  }

  const richMd = exportMod.buildFamilyMarkdown(richSnapshot, { now: fixedNow, householdName: '示例小家' })
  assert.match(richMd, /当前在库 4 种物品（4 个有效批次）；其中已过期 1 项、即将到期 2 项，进行中的用药计划 1 条。/)
  assert.match(richMd, /### 已过期（1 项）[\s\S]*全麦吐司[\s\S]*已过期 2 天/)
  assert.match(richMd, /### 即将到期（2 项）[\s\S]*巴氏鲜牛奶[\s\S]*2026-12-30[\s\S]*1 天后到期[\s\S]*布洛芬缓释胶囊[\s\S]*30 天后到期/)
  assert.match(richMd, /### 食品（2 种）/)
  assert.match(richMd, /### 药品（1 种）/)
  assert.match(richMd, /### 日用品（1 种）/)
  assert.match(richMd, /### 冰箱冷藏（2 个批次）/)
  assert.match(richMd, /### 客厅药箱（1 个批次）/)
  assert.match(richMd, /### 未指定位置（1 个批次）/)
  assert.match(richMd, /## 四、用药计划[\s\S]*\| 布洛芬缓释胶囊 \| 妈妈 \| 0\.3g · 1粒 \| 每天 \| 08:00 \/ 20:00 \| 2026-12-28 至 2027-01-05 \| 进行中 \|/)
  assert.match(richMd, /另有 1 条已结束或已取消的历史计划/)
  assert.match(richMd, /6901234567890/)
  assert.doesNotMatch(richMd, /2026-01-01/)
  console.log('PASS expiry_category_location_and_medication_grouping')

  // 3. 特殊字符转义（不破坏 Markdown 表格列数、不注入原始 HTML、不拆行）
  const trickySnapshot = {
    locations: [{ id: 1, name: 'A|B <橱柜>\n第二行' }],
    members: [{ id: 1, nickname: '[测试]_成员*' }],
    items: [
      { id: 1, name: '钙片 | `高钙` *特惠*\n换行', category: 'medicine', brand: 'A\\B', spec: '0.5g*60片_<tag>', unit: '瓶', barcode: '6900000000001', is_deleted: false },
    ],
    batches: [
      { id: 1, item_id: 1, quantity: 1, unit: '瓶', expiry_date: '2026-12-20', location_id: 1, status: 'active', is_deleted: false },
    ],
    medication_plans: [
      { id: 1, item_id: 1, member_id: 1, times: ['08:00'], freq: 'daily', start_date: '2026-12-01', end_date: null, status: 'active', spec: '1*2|3', dose_amount: '1', dose_unit: '片' },
    ],
  }
  const trickyMd = exportMod.buildFamilyMarkdown(trickySnapshot, { now: fixedNow })
  assert.doesNotMatch(trickyMd, /<tag>|<橱柜>/)
  assert.match(trickyMd, /&lt;tag&gt;/)
  assert.match(trickyMd, /钙片 \\\| \\`高钙\\` \\\*特惠\\\* 换行/)
  // 检查每个表格行的未转义 | 数量与表头一致
  const mdLines = trickyMd.split('\n')
  let expectedCols = null
  for (const line of mdLines) {
    if (line.startsWith('| ')) {
      const unescapedPipes = line.replace(/\\\|/g, '').match(/\|/g).length
      if (expectedCols === null) expectedCols = unescapedPipes
      else assert.equal(unescapedPipes, expectedCols, 'table column mismatch: ' + line)
    } else {
      expectedCols = null
    }
  }
  console.log('PASS markdown_special_char_escaping_and_table_integrity')

  // 4. buildFamilyExport(hid, 'markdown') 只读指定 5 张表，不碰过敏档案，不改既有 csv/json
  const db = mockDb(richSnapshot)
  const exp = load('utils/export.js', { database: db })
  const mdRes = await exp.buildFamilyExport(10, 'markdown', { now: fixedNow, householdName: '示例小家' })
  assert.deepEqual(db.calls.map((c) => c.table), ['items', 'batches', 'locations', 'medication_plans', 'members'])
  assert.ok(mdRes.markdown.includes('# 小咪掌家记 · 家庭库存与用药摘要（示例小家）'))
  assert.equal(mdRes.stats.items, 5)
  console.log('PASS buildFamilyExport_markdown_table_scope')

  // 5. pages/profile/profile.js exportmarkdown() 接线、确认弹层与 .md 文件导出
  const shared = []
  const modals = []
  const session = { data: { user: { id: 'u1' } }, error: null }
  const profileDb = mockDb({
    ...richSnapshot,
    members: [{ id: 2, owner_id: 'u1', household_id: 10, nickname: '妈妈', left_at: null }],
  })
  const wxMock = {
    env: { USER_DATA_PATH: '/mock-user' },
    showModal(opts) { modals.push(opts); opts.success({ confirm: true }) },
    showLoading() {},
    hideLoading() {},
    showToast() {},
    getFileSystemManager() {
      return {
        writeFile({ filePath, data, success }) {
          shared.push({ filePath, data })
          success()
        },
      }
    },
    shareFileMessage({ fileName, success }) {
      shared.push({ sharedFileName: fileName })
      success()
    },
  }
  const page = load('pages/profile/profile.js', { database: profileDb }, wxMock, session)
  page.profileContext = { userId: 'u1', householdId: 10, memberId: 2, isOwner: false }
  page.setData({ household: { id: 10, name: '示例小家' }, isOwner: false })
  page.exportmarkdown()
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(modals.length, 1)
  assert.match(modals[0].title, /Markdown/)
  assert.ok(shared.some((s) => s.sharedFileName && /^小咪掌家记摘要-\d{8}-\d+\.md$/.test(s.sharedFileName)))
  assert.ok(shared[0] && shared[0].data.includes('# 小咪掌家记 · 家庭库存与用药摘要（示例小家）'))
  assert.match(page.data.lastExportName, /^小咪掌家记摘要-\d{8}-\d+\.md$/)
  console.log('PASS profile_exportmarkdown_wiring')

  console.log('\nALL_MARKDOWN_EXPORT_TESTS_PASSED (5/5)')
  console.log('\n--- SAMPLE MARKDOWN EXPORT OUTPUT ---')
  console.log(richMd)
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
