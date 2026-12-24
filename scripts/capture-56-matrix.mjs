// 14 页 × 4 模式（56 组合）微信开发者工具原生渲染截图采集脚本
// 依赖 miniprogram-automator 原生 screenshot 接口，不依赖 Windows 桌面截图或前台窗口。
// 用法：node scripts/capture-56-matrix.mjs <automatorPort|launch> [outDir] [--allow-signed-out]
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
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

// 关键业务选择器/特征文本：至少命中一项才视为页面真实渲染
const PAGE_MARKERS = {
  home: ['home-board', 'care-home-head', 'family-setup', 'home-brand', '小咪掌家记'],
  inventory: ['inventory', '搜索', '库存'],
  item: ['item', '物资', '详情', '批次'],
  'item-form': ['item-form', '保存', '物资名称'],
  locations: ['locations', '位置', '收纳'],
  trash: ['trash', '回收站', '已删除'],
  scan: ['scan', '扫码', '条码'],
  'photo-recognize': ['photo', '拍照', '识别'],
  medication: ['medication', '用药', '今日', 'careLatestTakenTime'],
  'plan-form': ['plan-form', '用药计划', '保存'],
  adherence: ['adherence', '依从', '打卡', '记录'],
  allergy: ['allergy', '过敏', '禁忌'],
  profile: ['profile', '家庭', '关怀', '我的'],
  records: ['records', '记录', '流水'],
}

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function analyzePngBuffer(buf) {
  const result = { bytes: buf.length, width: 0, height: 0, avgLum: null, darkPct: null, uniformPct: null, isBlackScreen: false, isBlankScreen: false, parseError: null }
  try {
    if (buf.length < 33 || buf.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') {
      result.parseError = 'invalid png header'
      return result
    }
    let offset = 8
    let colorType = 6
    let bitDepth = 8
    const idats = []
    while (offset < buf.length) {
      const len = buf.readUInt32BE(offset)
      const type = buf.slice(offset + 4, offset + 8).toString('ascii')
      const data = buf.slice(offset + 8, offset + 8 + len)
      offset += 12 + len
      if (type === 'IHDR') {
        result.width = data.readUInt32BE(0)
        result.height = data.readUInt32BE(4)
        bitDepth = data[8]
        colorType = data[9]
      } else if (type === 'IDAT') {
        idats.push(data)
      } else if (type === 'IEND') {
        break
      }
    }
    if (!result.width || !result.height || bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
      result.parseError = `unsupported png format (${result.width}x${result.height} bd=${bitDepth} ct=${colorType})`
      return result
    }
    const bpp = colorType === 6 ? 4 : 3
    const stride = result.width * bpp
    const raw = zlib.inflateSync(Buffer.concat(idats))
    const prev = Buffer.alloc(stride)
    const curr = Buffer.alloc(stride)
    let pos = 0
    const sampleStepX = Math.max(1, Math.floor(result.width / 32))
    const sampleStepY = Math.max(1, Math.floor(result.height / 32))
    let count = 0
    let dark = 0
    let sumLum = 0
    let firstRgb = null
    let sameAsFirst = 0
    for (let y = 0; y < result.height; y++) {
      const filter = raw[pos++]
      for (let x = 0; x < stride; x++) {
        const v = raw[pos++]
        const a = x >= bpp ? curr[x - bpp] : 0
        const b = prev[x]
        const c = x >= bpp ? prev[x - bpp] : 0
        if (filter === 0) curr[x] = v
        else if (filter === 1) curr[x] = (v + a) & 255
        else if (filter === 2) curr[x] = (v + b) & 255
        else if (filter === 3) curr[x] = (v + ((a + b) >> 1)) & 255
        else {
          const p = a + b - c
          const pa = Math.abs(p - a)
          const pb = Math.abs(p - b)
          const pc = Math.abs(p - c)
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
          curr[x] = (v + pr) & 255
        }
      }
      if (y % sampleStepY === 0) {
        for (let x = 0; x < result.width; x += sampleStepX) {
          const i = x * bpp
          const r = curr[i]
          const g = curr[i + 1]
          const bl = curr[i + 2]
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl
          sumLum += lum
          if (lum < 8) dark++
          if (!firstRgb) firstRgb = [r, g, bl]
          if (Math.abs(r - firstRgb[0]) <= 3 && Math.abs(g - firstRgb[1]) <= 3 && Math.abs(bl - firstRgb[2]) <= 3) sameAsFirst++
          count++
        }
      }
      curr.copy(prev)
    }
    if (count > 0) {
      result.avgLum = Number((sumLum / count).toFixed(1))
      result.darkPct = Number(((100 * dark) / count).toFixed(1))
      result.uniformPct = Number(((100 * sameAsFirst) / count).toFixed(1))
      result.isBlackScreen = result.darkPct >= 98 && result.avgLum < 6
      result.isBlankScreen = result.uniformPct >= 99 && result.bytes < 6000
    }
  } catch (err) {
    result.parseError = String(err.message || err)
  }
  return result
}

async function inspectPage(page, pageName) {
  const actualPath = page ? String(page.path || '').replace(/^\/+/, '') : ''
  const expectedPath = `pages/${pageName}/${pageName}`
  const routeMatch = actualPath === expectedPath
  let authState = 'unknown'
  let hasLoginPanel = false
  let wxmlLen = 0
  let matchedMarkers = []
  let probeError = null
  try {
    const data = page && typeof page.data === 'function' ? await page.data() : {}
    if (data && typeof data.authState === 'string') authState = data.authState
    const wxml = page && typeof page.wxml === 'function' ? String(await page.wxml()) : ''
    wxmlLen = wxml.length
    hasLoginPanel = wxml.includes('wechat-login-panel') || authState === 'signed-out'
    const markers = PAGE_MARKERS[pageName] || [pageName]
    matchedMarkers = markers.filter((m) => wxml.includes(m))
  } catch (err) {
    probeError = String(err.message || err)
  }
  return {
    expectedPath,
    actualPath,
    routeMatch,
    authState,
    hasLoginPanel,
    wxmlLen,
    matchedMarkers,
    markerOk: matchedMarkers.length > 0,
    probeError,
  }
}

async function main() {
  const args = process.argv.slice(2)
  const allowSignedOut = args.includes('--allow-signed-out')
  const posArgs = args.filter((a) => !a.startsWith('--'))
  const target = posArgs[0] || 'launch'
  const outDir = path.resolve(posArgs[1] || 'docs/evidence/v1-review-20261224/screenshots-56')
  fs.mkdirSync(outDir, { recursive: true })

  let mp
  try {
    mp = /^\d{4,5}$/.test(target)
      ? await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + target })
      : await automator.launch({
        cliPath: 'D:\\微信web开发者工具\\cli.bat',
        projectPath: path.resolve('.'),
        timeout: 60000,
      })
  } catch (err) {
    const blockedManifest = {
      capturedAt: new Date().toISOString(),
      status: 'blocked',
      reason: `automator connect/launch failed: ${String(err.message || err)}`,
      total: PAGES.length * MODES.length,
      okCount: 0,
      failCount: 0,
      blockedCount: PAGES.length * MODES.length,
      duplicateGroups: [],
      items: [],
    }
    fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(blockedManifest, null, 2), 'utf8')
    console.error('[capture] BLOCKED:', blockedManifest.reason)
    process.exitCode = 2
    return
  }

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
      await wait(250)

      for (const pageName of PAGES) {
        const url = `/pages/${pageName}/${pageName}`
        const reasons = []
        let status = 'ok'
        let fileRel = null
        let sha256 = null
        let img = null
        let probe = null
        try {
          const page = TAB_PAGES.has(pageName)
            ? await mp.switchTab(url)
            : await mp.reLaunch(url)
          await wait(450)
          if (page && typeof page.setData === 'function') {
            await page.setData({
              themeClass: mode.theme === 'dark' ? 'theme-dark' : 'theme-light',
              largeText: mode.care,
            })
            await wait(200)
          }
          const currentPage = typeof mp.currentPage === 'function' ? await mp.currentPage() : page
          probe = await inspectPage(currentPage || page, pageName)
          if (!probe.routeMatch) reasons.push(`route_mismatch:${probe.actualPath}!=${probe.expectedPath}`)
          if (probe.probeError) reasons.push(`probe_error:${probe.probeError}`)
          if (!allowSignedOut && probe.hasLoginPanel) {
            reasons.push(`signed_out_login_gate:${probe.authState}`)
            status = 'blocked'
          }
          if (!probe.markerOk) reasons.push(`missing_business_marker:${pageName}`)

          const fileName = `${mode.id}__${pageName}.png`
          const fullPath = path.join(modeDir, fileName)
          const b64 = await mp.screenshot({})
          if (!b64) {
            reasons.push('empty_screenshot')
            status = 'fail'
          } else {
            const buf = Buffer.from(b64, 'base64')
            fs.writeFileSync(fullPath, buf)
            fileRel = `${mode.id}/${fileName}`
            sha256 = crypto.createHash('sha256').update(buf).digest('hex')
            img = analyzePngBuffer(buf)
            if (img.parseError) reasons.push(`png_parse_error:${img.parseError}`)
            if (img.isBlackScreen) {
              reasons.push(`black_screen:avgLum=${img.avgLum},darkPct=${img.darkPct}`)
              status = 'fail'
            }
            if (img.isBlankScreen) {
              reasons.push(`blank_screen:uniformPct=${img.uniformPct},bytes=${img.bytes}`)
              status = 'fail'
            }
          }
          if (reasons.length > 0 && status === 'ok') status = 'fail'
        } catch (err) {
          status = 'fail'
          reasons.push(String(err.message || err))
        }
        manifest.push({
          page: pageName,
          mode: mode.id,
          file: fileRel,
          ok: status === 'ok',
          status,
          reasons,
          sha256,
          bytes: img ? img.bytes : 0,
          image: img,
          probe,
        })
      }
      console.log(`[capture] Finished mode ${mode.id}: ok=${manifest.filter((x) => x.mode === mode.id && x.ok).length}/${PAGES.length}`)
    }
  } finally {
    await mp.disconnect()
  }

  // 重复截图检测：同一 hash 出现在 >= 2 张截图上时，全部标记为 duplicate_screenshot
  const byHash = new Map()
  for (const item of manifest) {
    if (!item.sha256) continue
    const list = byHash.get(item.sha256) || []
    list.push(item)
    byHash.set(item.sha256, list)
  }
  const duplicateGroups = []
  for (const [hash, items] of byHash.entries()) {
    if (items.length > 1) {
      duplicateGroups.push({ sha256: hash, count: items.length, pages: items.map((x) => `${x.mode}/${x.page}`) })
      for (const it of items) {
        it.ok = false
        if (it.status === 'ok') it.status = 'fail'
        if (!it.reasons.includes(`duplicate_screenshot:${hash.slice(0, 12)}`)) {
          it.reasons.push(`duplicate_screenshot:${hash.slice(0, 12)}`)
        }
      }
    }
  }

  const okCount = manifest.filter((m) => m.ok).length
  const blockedCount = manifest.filter((m) => m.status === 'blocked').length
  const failCount = manifest.filter((m) => m.status === 'fail').length
  const manifestPath = path.join(outDir, 'manifest.json')
  fs.writeFileSync(manifestPath, JSON.stringify({
    capturedAt: new Date().toISOString(),
    captureMethod: 'miniprogram-automator:mp.screenshot',
    allowSignedOut,
    status: okCount === manifest.length ? 'ok' : (blockedCount > 0 && failCount === 0 ? 'blocked' : 'fail'),
    total: manifest.length,
    okCount,
    failCount,
    blockedCount,
    duplicateGroups,
    items: manifest,
  }, null, 2), 'utf8')
  console.log(`[capture] DONE: ok=${okCount} fail=${failCount} blocked=${blockedCount} duplicates=${duplicateGroups.length} saved=${outDir}`)
  if (okCount !== manifest.length) process.exitCode = 1
}

main().catch((err) => {
  console.error('[capture] Fatal:', err)
  process.exitCode = 1
})
