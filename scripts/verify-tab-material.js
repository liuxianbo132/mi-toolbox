// 底部导航毛玻璃能力检测与降级自检：检测链（storage 开关 > CSS.supports > 视图层探针）、
// 保守降级、WXSS 门控结构与玻璃/实底两种材质下的最差对比度（AA 4.5:1）。
// 运行：node scripts/verify-tab-material.js
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const ROOT = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')

// 加载 custom-tab-bar 组件定义；instance 由调用方手工组装，便于注入探针与计时器。
function loadComponent({ stored, cssGlobal }) {
  const store = Object.assign({}, stored)
  const timers = []
  let config = null
  const wx = {
    getStorageSync: (key) => (key in store ? store[key] : ''),
    setStorageSync: (key, value) => { store[key] = value },
    removeStorageSync: (key) => { delete store[key] },
    switchTab() {},
    showActionSheet() {},
  }
  const sandbox = {
    wx,
    Component(options) { config = options },
    getCurrentPages: () => [],
    getApp: () => ({ globalData: { largeText: false }, getTheme: () => 'light' }),
    setTimeout: (fn) => timers.push(fn),
    clearTimeout: () => {},
  }
  if (cssGlobal !== undefined) sandbox.CSS = cssGlobal
  vm.runInNewContext(read('custom-tab-bar/index.js'), sandbox)
  assert.ok(config, 'Component definition should register')

  const timersRef = timers
  const instance = {
    data: Object.assign({}, config.data),
    setData(values) { Object.assign(this.data, values) },
    createSelectorQuery() {
      const handlers = []
      return {
        select() { return this },
        fields() { return this },
        exec(callback) { this._exec = callback; handlers.push(callback) },
        _handlers: handlers,
      }
    },
    _timers: timersRef,
    _flushTimer() {
      const fn = timersRef.shift()
      if (fn) fn()
    },
  }
  Object.assign(instance, config.methods)
  if (config.lifetimes && config.lifetimes.attached) config.lifetimes.attached.call(instance)
  if (config.lifetimes && config.lifetimes.ready) config.lifetimes.ready.call(instance)
  return instance
}

function settleProbe(instance, backgroundColor) {
  const query = instance.createSelectorQuery()
  instance.createSelectorQuery = () => query
  instance.probeMaterial()
  query._exec([{ backgroundColor }])
}

function main() {
  // 场景 1：storage 强制开关永远优先，走实底（降级模拟入口）
  {
    const instance = loadComponent({ stored: { mi_tabbar_force_solid: '1' } })
    assert.equal(instance.data.material, 'solid')
    assert.equal(instance.data.materialReason, 'forced')
  }

  // 场景 2：逻辑层有 CSS.supports 且支持 -> blur
  {
    const cssGlobal = { supports: (prop, value) => prop === 'backdrop-filter' && value === 'blur(2px)' }
    const instance = loadComponent({ cssGlobal })
    assert.equal(instance.data.material, 'blur')
    assert.equal(instance.data.materialReason, 'css-supports')
  }

  // 场景 3：CSS.supports 明确不支持 -> solid
  {
    const cssGlobal = { supports: () => false }
    const instance = loadComponent({ cssGlobal })
    assert.equal(instance.data.material, 'solid')
    assert.equal(instance.data.materialReason, 'css-supports')
  }

  // 场景 4：拿不到 CSS.supports -> 视图层探针翻白 -> blur
  {
    const instance = loadComponent({ cssGlobal: undefined })
    settleProbe(instance, 'rgb(255, 255, 255)')
    assert.equal(instance.data.material, 'blur')
    assert.equal(instance.data.materialReason, 'probe')
  }

  // 场景 5：探针是黑色（@supports 未命中）-> 保守 solid
  {
    const instance = loadComponent({ cssGlobal: undefined })
    settleProbe(instance, 'rgb(0, 0, 0)')
    assert.equal(instance.data.material, 'solid')
    assert.equal(instance.data.materialReason, 'probe')
  }

  // 场景 6：探针返回异常值（computedStyle 缺失）-> 保守 solid
  {
    const instance = loadComponent({ cssGlobal: undefined })
    settleProbe(instance, undefined)
    assert.equal(instance.data.material, 'solid')
    assert.equal(instance.data.materialReason, 'probe-miss')
  }

  // 场景 7：探针一直不回（exec 无回调）-> 超时保守 solid
  {
    const instance = loadComponent({ cssGlobal: undefined })
    instance.probeMaterial()
    instance._flushTimer()
    assert.equal(instance.data.material, 'solid')
    assert.equal(instance.data.materialReason, 'probe-timeout')
  }

  // 场景 8：检测完成后 sync()/主题切换不得重置材质判定
  {
    const cssGlobal = { supports: () => true }
    const instance = loadComponent({ cssGlobal })
    instance.sync('home')
    assert.equal(instance.data.material, 'blur')
  }

  // 场景 9：强制开关可随时打开并再次关闭重新检测
  {
    const cssGlobal = { supports: () => true }
    const instance = loadComponent({ cssGlobal })
    instance.setForcedSolid(true)
    assert.equal(instance.data.material, 'solid')
    assert.equal(instance.data.materialReason, 'forced')
    instance.setForcedSolid(false)
    assert.equal(instance.data.material, 'blur')
    assert.equal(instance.data.materialReason, 'css-supports')
  }

  // 结构断言：blur 必须同时被 JS class 与 @supports 双重门控；默认材质是半透明实底
  const wxss = read('custom-tab-bar/index.wxss')
  const wxml = read('custom-tab-bar/index.wxml')
  assert.match(wxss, /@supports \(\(backdrop-filter: blur\(18px\)\) or \(-webkit-backdrop-filter: blur\(18px\)\)\)[\s\S]*?\.tabs\.tab-blur \.tab-material/)
  assert.match(wxss, /\.tab-material \{[\s\S]*?background-color: var\(--tab-material-92\)/)
  assert.match(wxss, /\.tabs\.tab-solid \.tab-material/)
  assert.match(wxss, /\.tab-probe \{[\s\S]*?background-color: rgb\(0, 0, 0\)/)
  assert.match(wxss, /@supports \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\)\s*\{\s*\.tab-probe \{ background-color: rgb\(255, 255, 255\); \}/)
  assert.match(wxss, /@media \(prefers-reduced-transparency: reduce\)[\s\S]*?\.tabs\.tab-blur \.tab-material, \.tabs\.tab-solid \.tab-material/)
  assert.match(wxss, /--tab-material-glass: rgba\(255, 253, 248, \.85\)/)
  assert.match(wxss, /--tab-material-glass: rgba\(36, 33, 29, \.85\)/)
  assert.match(wxml, /tab-\{\{material\}\}/)
  assert.match(wxml, /class="tab-probe"/)

  // 最差对比度：玻璃/实底分别压在纯黑（浅色）与纯白（深色）内容上仍要 ≥4.5:1
  const lin = (v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
  const lum = (hex) => {
    const [r, g, b] = hex.replace('#', '').match(/../g).map((h) => lin(parseInt(h, 16) / 255))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a, b) => {
    const [hi, lo] = lum(a) > lum(b) ? [lum(a), lum(b)] : [lum(b), lum(a)]
    return (hi + 0.05) / (lo + 0.05)
  }
  const over = (fg, behind, alpha) => {
    const f = fg.replace('#', '').match(/../g).map((h) => parseInt(h, 16))
    const c = behind.replace('#', '').match(/../g).map((h) => parseInt(h, 16))
    return '#' + f.map((v, i) => Math.round(alpha * v + (1 - alpha) * c[i]).toString(16).padStart(2, '0')).join('')
  }
  const scale = (hex, k) => {
    const f = hex.replace('#', '').match(/../g).map((h) => Math.min(255, Math.round(parseInt(h, 16) * k)))
    return '#' + f.map((v) => v.toString(16).padStart(2, '0')).join('')
  }
  const cases = [
    ['浅色玻璃 文字 #5e5652 / 玻璃底压纯黑', '#5e5652', over('#fffdfa', '#000000', 0.85)],
    ['浅色玻璃 图标(brightness .62) / 玻璃底压纯黑', scale('#8E8E93', 0.62), over('#fffdfa', '#000000', 0.85)],
    ['浅色实底 文字 #5e5652 / 实底压纯黑', '#5e5652', over('#fffdfa', '#000000', 0.92)],
    ['浅色实底 图标(brightness .62) / 实底压纯黑', scale('#8E8E93', 0.62), over('#fffdfa', '#000000', 0.92)],
    ['浅色选中 文字+图标 #307041 / 选中芯片', '#307041', '#e2eddb'],
    ['浅色扫码 白字 / 渐变最浅端', '#ffffff', '#4d7f47'],
    ['深色玻璃 文字 #d6c9be / 玻璃底压纯白', '#d6c9be', over('#24211d', '#ffffff', 0.85)],
    ['深色玻璃 图标(brightness 1.7) / 玻璃底压纯白', scale('#8E8E93', 1.7), over('#24211d', '#ffffff', 0.85)],
    ['深色实底 文字 #d6c9be / 实底压纯白', '#d6c9be', over('#24211d', '#ffffff', 0.94)],
    ['深色实底 图标(brightness 1.7) / 实底压纯白', scale('#8E8E93', 1.7), over('#24211d', '#ffffff', 0.94)],
    ['深色选中 文字 #91ca8c / 选中芯片', '#91ca8c', '#283b29'],
    ['深色选中 图标(brightness 2.5) / 选中芯片', scale('#307041', 2.5), '#283b29'],
    ['深色扫码 白字 / 渐变最浅端', '#ffffff', '#47764b'],
  ]
  const lines = ['底部导航材质对比度（WCAG AA 正文 4.5:1）']
  for (const [label, fg, bg] of cases) {
    const value = ratio(fg, bg)
    lines.push('  ' + label.padEnd(52) + value.toFixed(2) + ':1')
    assert.ok(value >= 4.5, label + ' 只有 ' + value.toFixed(2) + ':1')
  }
  console.log(lines.join('\n'))
  console.log('PASS: 底部导航毛玻璃能力检测、保守降级与最差对比度全部达标（9 组场景 + 结构断言 + ' + cases.length + ' 组对比度）')
}

main()
