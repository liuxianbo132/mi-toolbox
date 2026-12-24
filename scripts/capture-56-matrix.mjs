// 14 页 × 4 模式（56 组合）微信开发者工具真实渲染截图采集脚本
// 用法：node scripts/capture-56-matrix.mjs <automatorPort> [outDir]
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const automator = require('miniprogram-automator')

const PAGES = [
  'home', 'inventory', 'item', 'item-form', 'locations', 'trash', 'scan',
  'photo-recognize', 'medication', 'plan-form', 'adherence', 'allergy', 'profile', 'records',
]

const TAB_PAGES = new Set(['home', 'inventory', 'medication', 'profile'])

const MODES = [
  { id: 'light-standard', theme: 'light', care: false },
  { id: 'dark-standard', theme: 'dark', care: false },
  { id: 'light-care', theme: 'light', care: true },
  { id: 'dark-care', theme: 'dark', care: true },
]

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function main() {
  const target = process.argv[2] || 'launch'
  const outDir = path.resolve(process.argv[3] || 'docs/evidence/v1-review-20261224/screenshots-56')
  fs.mkdirSync(outDir, { recursive: true })
  const mp = /^\d{4,5}$/.test(target)
    ? await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + target })
    : await automator.launch({
      cliPath: 'D:\\微信web开发者工具\\cli.bat',
      projectPath: path.resolve('.'),
      timeout: 60000,
    })
  const manifest = []
  try {
    for (const mode of MODES) {
      const modeDir = path.join(outDir, mode.id)
      fs.mkdirSync(modeDir, { recursive: true })
      await mp.evaluate((m) => {
        const app = getApp()
        if (app && typeof app.setThemeMode === 'function') app.setThemeMode(m.theme)
        if (app && typeof app.setCareMode === 'function') app.setCareMode(m.care ? 'on' : 'off')
      }, mode)
      await wait(200)

      for (const pageName of PAGES) {
        const url = `/pages/${pageName}/${pageName}`
        try {
          const page = TAB_PAGES.has(pageName)
            ? await mp.switchTab(url)
            : await mp.reLaunch(url)
          await wait(350)
          if (page && typeof page.setData === 'function') {
            await page.setData({
              themeClass: mode.theme === 'dark' ? 'theme-dark' : 'theme-light',
              largeText: mode.care,
            })
            await wait(150)
          }
          const fileName = `${mode.id}__${pageName}.png`
          const fullPath = path.join(modeDir, fileName)
          const b64 = await mp.screenshot({})
          if (b64) {
            fs.writeFileSync(fullPath, Buffer.from(b64, 'base64'))
            manifest.push({ page: pageName, mode: mode.id, file: `${mode.id}/${fileName}`, ok: true, bytes: fs.statSync(fullPath).size })
          } else {
            manifest.push({ page: pageName, mode: mode.id, ok: false, error: 'empty screenshot' })
          }
        } catch (err) {
          manifest.push({ page: pageName, mode: mode.id, ok: false, error: String(err.message || err) })
        }
      }
      console.log(`[capture] Finished mode ${mode.id}: ${manifest.filter((x) => x.mode === mode.id && x.ok).length}/${PAGES.length}`)
    }
  } finally {
    await mp.disconnect()
  }

  const okCount = manifest.filter((m) => m.ok).length
  const manifestPath = path.join(outDir, 'manifest.json')
  fs.writeFileSync(manifestPath, JSON.stringify({
    capturedAt: new Date().toISOString(),
    total: manifest.length,
    okCount,
    failCount: manifest.length - okCount,
    items: manifest,
  }, null, 2), 'utf8')
  console.log(`[capture] DONE: ${okCount}/${manifest.length} screenshots saved to ${outDir}`)
  if (okCount !== manifest.length) process.exitCode = 1
}

main().catch((err) => {
  console.error('[capture] Fatal:', err)
  process.exitCode = 1
})
