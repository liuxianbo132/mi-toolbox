// P3 原补充项五件自检（静态 + 单元）：长名称 / 统一状态反馈 / 批次排序 / 未登录导航 / 组件一致性
// 运行：node scripts/verify-v31-p3.js
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const PAGES = JSON.parse(read('app.json')).pages

function block(css, selector) {
  const start = css.indexOf(selector)
  assert.ok(start >= 0, 'missing selector: ' + selector)
  const end = css.indexOf('}', start)
  return css.slice(start, end)
}

// ---------- 1. 库存长名称：卡片两行截断（含大字模式），详情显示全名 ----------
{
  const inv = read('pages/inventory/inventory.wxss')
  const nameBlock = block(inv, '.inv-card-name {')
  assert.ok(nameBlock.includes('-webkit-line-clamp: 2'), '库存卡片名应两行截断')
  assert.ok(nameBlock.includes('max-height: 2.48em'), '库存卡片名应限制两行高度')
  assert.ok(!inv.includes('.inv-card-name') || !/:not\(\.large-text\)[^{]*\.inv-card-name\s*\{/.test(inv), '两行截断应覆盖大字模式，不得只限普通字号')
  const home = read('pages/home/home.wxss')
  assert.ok(block(home, '.home-item-name {').includes('-webkit-line-clamp: 2'), '首页卡片名应两行截断')
  const item = read('pages/item/item.wxss')
  const detail = block(item, '.detail-name {')
  assert.ok(!detail.includes('line-clamp'), '详情名不应截断，需可看全名')
  assert.ok(detail.includes('overflow-wrap'), '详情名应可换行展示全名')
}

// ---------- 2. 统一状态反馈：toast 一律显式 icon，成功=success/其余=none ----------
{
  const files = PAGES.map((p) => p + '.js')
    .concat(['components/wechat-login-panel/wechat-login-panel.js'])
  let successToasts = 0
  files.forEach((file) => {
    const lines = read(file).split('\n')
    lines.forEach((line, i) => {
      if (!line.includes('wx.showToast')) return
      const literal = /icon:\s*'(?:success|none)'/.test(line)
      // 变量 icon（含 { title, icon } 简写）：要求该文件内所有 icon 赋值字面量都限于 success|none
      const variable = (/icon:\s*[A-Za-z_$][\w$]*\s*[,}]/.test(line) || /\bicon\s*[},]/.test(line)) &&
        !/icon\s*=\s*'(?!(?:success|none)')/.test(read(file))
      assert.ok(literal || variable, `${file}:${i + 1} toast 必须显式 icon: success|none`)
      if (/icon:\s*'success'/.test(line)) {
        successToasts++
        const title = (line.match(/title:\s*(?:'([^']*)'|([a-zA-Z][^,}]*))/) || [])[1]
        // 成功口径：完成态文案必须含「已」（变量标题按调用点上下文人工核对，此处仅约束字面量）
        if (title) assert.ok(title.includes('已'), `${file}:${i + 1} success toast 文案应为完成态: ${title}`)
      }
    })
  })
  assert.ok(successToasts >= 10, '成功 toast 样本过少，扫描可能失效')
  // 部分成功口径保留 none：文件已保存但分享未完成 / 结果待确认
  const profile = read('pages/profile/profile.js')
  assert.ok(profile.includes("title: '已保存文件，分享未完成', icon: 'none'"), '部分成功提示应保留 none 并说明结果')
  assert.ok(profile.includes("title: '已发送', icon: 'success'"), '完成的分享应统一 success')
}

// ---------- 3. 批次排序与操作：纯函数口径 + 操作入口 ----------
{
  delete require.cache[require.resolve('../utils/batch-display')]
  const { sortBatchesForDisplay, compareBatchDisplay } = require('../utils/batch-display')
  const rows = [
    { id: 'c', displayExpiry: '2027-01-01' },
    { id: 'b', displayExpiry: '2026-05-01' },
    { id: 'a2', displayExpiry: '2026-05-01' },
    { id: 3, displayExpiry: '2026-04-02' },
    { id: 11, displayExpiry: '2026-04-02' },
  ]
  const input = rows.map((r) => r.id)
  const sorted = sortBatchesForDisplay(rows)
  assert.deepEqual(sorted.map((r) => String(r.id)), ['11', '3', 'a2', 'b', 'c'], '应按实际到期日升序、同日按 id 字符串序稳定排列')
  assert.deepEqual(input, ['c', 'b', 'a2', 3, 11], '不得改写调用方数组')
  assert.equal(compareBatchDisplay({ displayExpiry: '2026-01-01' }, {}), 1, '空到期日键按空串处理排最前（实践中 decorateBatches 必填 displayExpiry）')
  const itemWxml = read('pages/item/item.wxml')
  assert.ok(itemWxml.includes('batch-sort-note'), '在库分区应展示排序口径说明')
  assert.ok(itemWxml.includes('新增批次'), '在库分区应有新增批次入口')
  assert.ok(itemWxml.includes('batch-menu'), '在库批次应有「更多」操作入口')
  assert.ok(itemWxml.includes('bindtap="onBatchTap"'), '历史批次应有操作菜单入口')
  const itemJs = read('pages/item/item.js')
  assert.ok(itemJs.includes("require('../../utils/batch-display')"), '详情页应使用统一排序函数')
  assert.ok(!itemJs.includes('decorated.sort'), '不应再保留页内散落的排序实现')
}

// ---------- 4. 未登录导航：登录引导说明可解锁功能；回收站与全局一致 ----------
{
  const panel = read('components/wechat-login-panel/wechat-login-panel.wxml')
  assert.ok(panel.includes('登录后可使用'), '登录引导应说明登录后可用的功能')
  assert.ok(panel.includes('库存') && panel.includes('用药'), '功能说明应覆盖库存与用药')
  const panelWxss = read('components/wechat-login-panel/wechat-login-panel.wxss')
  assert.ok(panelWxss.includes('.welcome-unlock'), '功能说明行应有样式')
  const appWxss = read('app.wxss')
  const darkStart = appWxss.indexOf('.theme-dark {')
  const darkBlock = appWxss.slice(darkStart, appWxss.indexOf('\n}', darkStart))
  assert.ok(darkBlock.includes('--welcome-unlock-ink'), '深色作用域应提供功能说明行颜色令牌')

  // 除扫码页（相机流内轻提示）外，所有带未登录态的页面统一使用登录引导组件
  const panelPages = []
  PAGES.forEach((pagePath) => {
    const wxml = read(pagePath + '.wxml')
    if (!wxml.includes("'signed-out'")) return
    if (pagePath === 'pages/scan/scan') return
    assert.ok(wxml.includes('wechat-login-panel'), pagePath + ' 未登录态应使用统一登录引导')
    const js = read(pagePath + '.js')
    assert.ok(js.includes('onWechatLogin') || js.includes('onwechatlogin'), pagePath + ' 缺少登录回调')
    panelPages.push(pagePath)
  })
  assert.ok(panelPages.includes('pages/trash/trash'), '回收站未登录态应并入统一登录引导')
  const trashJson = JSON.parse(read('pages/trash/trash.json'))
  assert.ok(trashJson.usingComponents['wechat-login-panel'], '回收站应注册登录引导组件')
}

// ---------- 5. 组件一致性：危险确认色唯一，彻底删除按钮并入 btn-danger ----------
{
  const colors = new Set()
  PAGES.forEach((pagePath) => {
    const js = read(pagePath + '.js')
    const re = /confirmColor:\s*'(#[0-9A-Fa-f]{6})'/g
    let m
    while ((m = re.exec(js))) colors.add(m[1].toUpperCase())
  })
  assert.deepEqual([...colors], ['#C4271E'], '危险确认对话框颜色应全站唯一（--color-red 浅色值）')
  const trashWxml = read('pages/trash/trash.wxml')
  assert.ok(!trashWxml.includes('purge-button'), '回收站不应保留私有危险按钮类')
  assert.equal((trashWxml.match(/class="btn-danger"/g) || []).length, 2, '彻底删除按钮应并入 btn-danger')
  const trashWxss = read('pages/trash/trash.wxss')
  assert.ok(!trashWxss.includes('.purge-button'), '回收站样式应移除私有危险按钮规则')
}

console.log('PASS: P3 五项自检（长名称两行截断/toast 反馈口径/批次排序纯函数/未登录引导一致/组件一致性清单）')
