// Self-contained static-render harness for the 2026-12-01 dark state-action fix.
// Reads ONLY files inside this isolation workspace (plus the pre-fix component file
// extracted with `git show HEAD:components/state-view/state-view.wxss`) and turns
// them into HTML so a browser engine can show the real cascade of the dark @media
// block. It is a static CSS render, not a WeChat simulator or device screenshot.
const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')

const ROOT = 'd:/Code/Orca/workplaces/mi-toolbox/fix-dark-state-action'
const OUT = path.join(ROOT, 'docs/evidence/2026-12-01-dark-state-action')
const APP = path.join(ROOT, 'app.wxss')
const SV_AFTER = path.join(ROOT, 'components/state-view/state-view.wxss')
const SV_BEFORE = 'C:/Users/Cl/AppData/Local/Temp/state-view.before.wxss'

// The pre-fix component file is the committed version, so the "before" shot cannot
// silently pick up the fix; regenerate it if the temp copy is missing.
if (!fs.existsSync(SV_BEFORE)) {
  fs.writeFileSync(SV_BEFORE, execSync('git show HEAD:components/state-view/state-view.wxss', { cwd: ROOT }))
}
fs.mkdirSync(OUT, { recursive: true })

// Mechanical WXSS -> browser CSS: `page` selector -> `body`, rpx -> px at 750 design width.
const toCss = (src) => src
  .replace(/(^|\n)(\s*)page\s*\{/g, (m, lead, indent) => lead + indent + 'body {')
  .replace(/(-?\d*\.?\d+)rpx/g, (m, n) => (parseFloat(n) * 0.5) + 'px')

const appCss = toCss(fs.readFileSync(APP, 'utf8'))
const beforeCss = toCss(fs.readFileSync(SV_BEFORE, 'utf8'))
const afterCss = toCss(fs.readFileSync(SV_AFTER, 'utf8'))

const markup = `
<div class="state-card">
  <div class="state-title">家里还没有库存记录</div>
  <div class="state-desc">和小咪一起记下第一件物品吧</div>
  <button class="state-action" size="mini">添加物品</button>
</div>`

const html = (title, compCss) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>${title}</title><style>
html, body { min-height: 100%; margin: 0; }
body { display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; }
button { border: 0; font: inherit; } /* approximate WeChat <button> defaults for this static render */
${appCss}
${compCss}
</style></head><body>${markup}</body></html>`

fs.writeFileSync(path.join(OUT, 'light-after.html'), html('light-after', afterCss))
fs.writeFileSync(path.join(OUT, 'dark-after.html'), html('dark-after', afterCss))
fs.writeFileSync(path.join(OUT, 'dark-before.html'), html('dark-before', beforeCss))
console.log('harness written to', OUT)
