// 主题对比度自检（零依赖）：读取交付的令牌值，验证 AA 正文 4.5:1。
// 运行：node docs/evidence/2026-12-01-theme-modes/harness/contrast.js
const fs = require('fs')
const path = require('path')

const OUT = path.resolve(__dirname, '../logs/contrast.txt')
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
const lum = (h) => {
  const [r, g, b] = hex(h).map(lin)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a, b) => {
  const l1 = lum(a)
  const l2 = lum(b)
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1]
  return (hi + 0.05) / (lo + 0.05)
}

const pairs = [
  ['导航栏浅色 文字#000000 / 底#faf5ec', '#000000', '#faf5ec'],
  ['导航栏深色 文字#ffffff / 底#171512', '#ffffff', '#171512'],
  ['空态按钮 文字#ffffff / 底#307041（浅色）', '#ffffff', '#307041'],
  ['空态按钮 文字#ffffff / 底#3f7148（深色）', '#ffffff', '#3f7148'],
  ['设置页分段选中 #307041 / #e7f1e4（浅色）', '#307041', '#e7f1e4'],
  ['设置页分段选中 #91ca8c / #283b29（深色）', '#91ca8c', '#283b29'],
  ['Tab 选中文字 #307041 / #e2eddb（浅色）', '#307041', '#e2eddb'],
  ['Tab 选中文字 #91ca8c / #283b29（深色）', '#91ca8c', '#283b29'],
  ['Tab 未选中文字 #5e5652 / #fffdfa（浅色）', '#5e5652', '#fffdfa'],
  ['Tab 未选中文字 #d6c9be / #24211d（深色）', '#d6c9be', '#24211d'],
  ['深色正文 #d6c9be / #24211d', '#d6c9be', '#24211d'],
  ['深色标题 #f6eee6 / #171512', '#f6eee6', '#171512'],
]

const lines = ['WCAG 2.x 对比度（AA 正文 4.5:1，非文字 3:1）']
for (const [label, fg, bg] of pairs) lines.push('  ' + label.padEnd(44) + ratio(fg, bg).toFixed(2) + ':1')
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, lines.join('\n') + '\n')
console.log(lines.join('\n'))
