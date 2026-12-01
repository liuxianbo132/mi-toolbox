// V3.1 P4 依从性轻量动效静态校验：时长 ≤300ms、只动合成层属性、减少动效双保险。
const assert = require('assert')
const { readFileSync } = require('fs')
const { join } = require('path')
const { Script } = require('vm')

const root = join(__dirname, '..')
const read = (name) => readFileSync(join(root, name), 'utf8')
const wxss = read('pages/adherence/adherence.wxss')
const js = read('pages/adherence/adherence.js')
const wxml = read('pages/adherence/adherence.wxml')

// 1. 时长上限：所有 ms 声明 ≤300ms（本页不得出现长动画）；先去注释避免把说明文字当成声明。
const wxssCode = wxss.replace(/\/\*[\s\S]*?\*\//g, '')
const durations = [...wxssCode.matchAll(/(\d+)\s*ms/g)].map((m) => Number(m[1]))
assert.ok(durations.length > 0, '缺少 P4 动效时长声明')
assert.ok(durations.every((ms) => ms > 0 && ms <= 300), `动效时长必须 ≤300ms，实际: ${durations.join(',')}`)
const jsDuration = Number((js.match(/RATE_ANIM_MS\s*=\s*(\d+)/) || [])[1])
assert.ok(jsDuration > 0 && jsDuration <= 300, `圆环步进时长必须 ≤300ms，实际: ${jsDuration}`)

// 2. 合成层约束：关键帧只动 opacity/transform，不触碰布局/尺寸属性。
const frames = [...wxss.matchAll(/@keyframes\s+adherence-[^{]*\{([\s\S]*?)\n\}/g)].map((m) => m[1])
assert.equal(frames.length, 2, '应有 bar-in 与 fade-in 两组关键帧')
const layoutProps = /\b(width|height|margin|padding|top|left|right|bottom|font-size|border-width)\s*:/i
for (const frame of frames) {
  const props = [...frame.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1].toLowerCase())
  assert.ok(props.every((p) => p === 'opacity' || p === 'transform'), `关键帧只允许 opacity/transform，实际: ${props.join(',')}`)
  assert.ok(!layoutProps.test(frame), '关键帧不得动画化布局属性')
}

// 3. 减少动效双保险：WXSS 媒体查询 + storage 开关类，且 JS 直切终态。
assert.ok(/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(wxss), '缺少 prefers-reduced-motion 媒体查询')
assert.ok(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?transition:\s*none[\s\S]*?animation:\s*none/.test(wxss), '媒体查询需关闭过渡与动画')
assert.ok(/\.motion-off\s+\.bar[^{]*\{[^}]*animation:\s*none/.test(wxss), '缺少 .motion-off 兜底关闭动画')
assert.ok(/REDUCED_MOTION_KEY\s*=\s*'mi_reduced_motion'/.test(js), '缺少 mi_reduced_motion 存储键')
assert.ok(/if\s*\(target === null \|\| from === target \|\| reducedMotion\(\)\)/.test(js), '减少动效时应直接切终态')
assert.ok(/onUnload\(\)\s*\{\s*this\.stopRateAnimation\(\)/.test(js), '离开页面需清理步进定时器')
assert.ok(/\{\{motionClass\}\}/.test(wxml), '页面根节点未绑定 motionClass')

// 4. JS 语法可编译。
new Script(js, { filename: 'adherence.js' })

console.log(`PASS: P4 motion (${durations.join('/')}ms + 步进 ${jsDuration}ms, reduced-motion 双保险)`)
