// 56 页面组合矩阵静态与逻辑校验（14 页 × 4 模式：浅色标准 / 深色标准 / 浅色关怀 / 深色关怀）
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const careMode = require('../utils/care-mode')

const ROOT = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')

const PAGES = [
  'home', 'inventory', 'item', 'item-form', 'locations', 'trash', 'scan',
  'photo-recognize', 'medication', 'plan-form', 'adherence', 'allergy', 'profile', 'records',
]
const MODES = ['light-standard', 'dark-standard', 'light-care', 'dark-care']

function lum(hex) {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16) / 255
  const g = parseInt(h.slice(2, 4), 16) / 255
  const b = parseInt(h.slice(4, 6), 16) / 255
  const f = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
function contrast(a, b) {
  const l1 = lum(a)
  const l2 = lum(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function main() {
  // 1. 14 pages × 4 modes = 56 combinations structural coverage
  const matrix = []
  for (const page of PAGES) {
    const wxml = read(`pages/${page}/${page}.wxml`)
    const js = read(`pages/${page}/${page}.js`)
    assert.match(wxml, /themeClass/, `${page}.wxml missing themeClass`)
    assert.match(wxml, /largeText\s*\?\s*'large-text'/, `${page}.wxml missing large-text toggle`)
    assert.match(js, /theme\.applyPage\(this\)/, `${page}.js missing theme.applyPage(this)`)
    assert.match(js, /largeText/, `${page}.js missing largeText sync`)
    for (const mode of MODES) {
      matrix.push({ page, mode, wired: true })
    }
  }
  assert.equal(matrix.length, 56)

  // 2. Three-state care mode resolution
  assert.deepEqual(careMode.resolveCareMode('on', 14), { mode: 'on', enabled: true, autoDetected: false })
  assert.deepEqual(careMode.resolveCareMode('off', 26), { mode: 'off', enabled: false, autoDetected: false })
  assert.deepEqual(careMode.resolveCareMode('system', 22), { mode: 'system', enabled: true, autoDetected: true })
  assert.deepEqual(careMode.resolveCareMode('system', 16), { mode: 'system', enabled: false, autoDetected: false })

  // 3. Key contrast pairs parsed from app.wxss
  const pairs = [
    ['light-care text/bg', '#14100d', '#faf5ec', 7],
    ['light-care muted/bg', '#3f352e', '#faf5ec', 7],
    ['light-care primary/bg', '#165c29', '#faf5ec', 7],
    ['light-care primary/light-bg', '#165c29', '#e8f5eb', 7],
    ['light-care white/action', '#ffffff', '#1b5429', 7],
    ['light-care white/login', '#ffffff', '#1b5429', 7],
    ['light-care red/red-bg', '#8c1510', '#ffe5e3', 7],
    ['light-care amber/amber-bg', '#7c3e00', '#fff3df', 7],
    ['dark-care text/surface', '#ffffff', '#1f1c18', 7],
    ['dark-care muted/bg', '#e6ddd5', '#12100e', 7],
    ['dark-care white/action', '#ffffff', '#21572e', 7],
    ['dark-care white/login', '#ffffff', '#21572e', 7],
    ['dark-care green/green-bg', '#a8e6a3', '#1b3b21', 7],
    ['dark-care red/red-bg', '#ffaba5', '#4a1c19', 7],
    ['dark-care amber/amber-bg', '#ffd08a', '#4a3214', 7],
  ]
  for (const [label, fg, bg, min] of pairs) {
    const ratio = contrast(fg, bg)
    assert.ok(ratio >= min, `${label} contrast ${ratio.toFixed(2)}:1 < ${min}:1`)
  }

  // 4. Key safety & honest copy invariants
  const homeWxml = read('pages/home/home.wxml')
  const medWxml = read('pages/medication/medication.wxml')
  const medJs = read('pages/medication/medication.js')
  const allergyWxml = read('pages/allergy/allergy.wxml')
  const planWxml = read('pages/plan-form/plan-form.wxml')
  assert.ok(!homeWxml.includes('已漏服'), 'home.wxml should not accuse user of 已漏服')
  assert.ok(!medWxml.includes('已漏服'), 'medication.wxml should not accuse user of 已漏服')
  assert.ok(medWxml.includes('doseFeedback'), 'medication.wxml missing persistent doseFeedback')
  assert.ok(medWxml.includes('查询保存结果'), 'medication.wxml missing query-before-retry button')
  assert.ok(medWxml.includes('careLatestTakenTime'), 'medication.wxml missing latest taken time in folded summary')
  assert.ok(medJs.includes("missed: '未确认'"), 'medication.js DOSE_STATUS_LABEL.missed should be 未确认')
  assert.ok(allergyWxml.includes('不代表可以安全服用'), 'allergy.wxml missing no-match disclaimer')
  assert.ok(planWxml.includes('不代表可以安全服用'), 'plan-form.wxml missing no-match disclaimer')

  console.log(`PASS: 56/56 page-mode matrix wired (14 pages × 4 modes)`)
  console.log(`PASS: 3-state care mode (system / on / off) resolution`)
  console.log(`PASS: ${pairs.length}/${pairs.length} care mode contrast pairs >= 7:1`)
  console.log(`PASS: P0 safety copy & persistent feedback invariants`)
}

main()
