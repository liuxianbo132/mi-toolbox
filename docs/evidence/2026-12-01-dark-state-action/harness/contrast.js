// Recompute the effective colors and WCAG contrast from files in this isolation
// workspace only (app.wxss tokens + state-view.wxss override).
const fs = require('fs')
const path = require('path')

const ROOT = 'd:/Code/Orca/workplaces/mi-toolbox/fix-dark-state-action'
const app = fs.readFileSync(path.join(ROOT, 'app.wxss'), 'utf8')
const sv = fs.readFileSync(path.join(ROOT, 'components/state-view/state-view.wxss'), 'utf8')

const mediaStart = app.indexOf('@media (prefers-color-scheme: dark)')
const light = mediaStart === -1 ? app : app.slice(0, mediaStart)
const dark = mediaStart === -1 ? '' : app.slice(mediaStart)

const token = (src, name) => {
  const m = src.match(new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{3,8})'))
  return m ? m[1] : null
}
const lum = (hex) => {
  const c = hex.replace('#', '').match(/../g).map(h => parseInt(h, 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const contrast = (a, b) => {
  const l1 = lum(a), l2 = lum(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

const lightInk = token(light, 'warm-success')       // --color-primary-ink in light
const lightAction = token(light, 'warm-action')
const darkSuccess = token(dark, 'warm-success')     // --color-primary-ink in dark (old bg)
const darkAction = token(dark, 'warm-action')       // new bg
const darkSurface = token(dark, 'warm-surface')
const lightSurface = token(light, 'warm-surface')

const override = /@media \(prefers-color-scheme: dark\)\s*\{\s*\.state-action\s*\{\s*background:\s*var\(--warm-action,\s*#3f7148\);\s*\}\s*\}/.test(sv)
const darkEnabled = fs.existsSync(path.join(ROOT, 'theme.json'))
  && JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).darkmode === true

const row = (label, fg, bg) => `  ${label.padEnd(34)} ${fg} on ${bg}  ${contrast(fg, bg).toFixed(2)}:1`

console.log('dark configuration present in this workspace:', darkEnabled)
console.log('state-view dark override present:', override)
console.log('tokens: light --warm-success=' + lightInk + ' --warm-action=' + lightAction + ' --warm-surface=' + lightSurface)
console.log('tokens: dark  --warm-success=' + darkSuccess + ' --warm-action=' + darkAction + ' --warm-surface=' + darkSurface)
console.log('WCAG 2.x contrast (AA normal text = 4.5:1, AA large = 3:1):')
console.log(row('light .state-action (unchanged)', '#FFFFFF', lightInk))
console.log(row('dark .state-action before fix', '#FFFFFF', darkSuccess))
console.log(row('dark .state-action after fix', '#FFFFFF', darkAction))
console.log(row('dark button vs dark card surface', darkAction, darkSurface))
