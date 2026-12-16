// 独立 AI 识别 PoC 本地可视化测试服务器（仅监听 127.0.0.1，不影响任何正式业务与数据库）
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPocEngine } from './engine.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const htmlPath = path.join(__dirname, 'public', 'index.html')
const host = process.env.POC_HOST || '127.0.0.1'
const port = Number(process.env.POC_PORT || 4100)
const engine = createPocEngine(process.env)

const MAX_BODY_BYTES = 24 * 1024 * 1024 // 双图 Base64 上限 24MB

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体过大，请压缩图片后重试'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8')
        resolve(raw ? JSON.parse(raw) : {})
      } catch {
        reject(Object.assign(new Error('JSON 格式错误'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(payload)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${host}:${port}`)
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      const html = fs.readFileSync(htmlPath, 'utf8')
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(html)
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/config') {
      const cfg = engine.getRuntimeConfig()
      // 严禁把 apiKey 暴露给前端
      const { apiKey: _hidden, ...safeCfg } = cfg
      sendJson(res, 200, safeCfg)
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/recognize') {
      const body = await readJsonBody(req)
      const result = await engine.recognize({
        mode: body.mode,
        productImage: body.productImage,
        dateImage: body.dateImage || null,
        visionModel: body.visionModel,
        ocrModel: body.ocrModel,
      })
      sendJson(res, 200, result)
      return
    }
    sendJson(res, 404, { ok: false, error: 'Not Found' })
  } catch (err) {
    const status = typeof err?.status === 'number' ? err.status : 500
    sendJson(res, status, {
      ok: false,
      code: err?.code || 'INTERNAL_ERROR',
      error: err?.message || '服务内部错误',
      durationMs: err?.durationMs || null,
    })
  }
})

server.listen(port, host, () => {
  const cfg = engine.getRuntimeConfig()
  console.log(`[AI-PoC] 测试台已启动: http://${host}:${port}`)
  console.log(`[AI-PoC] API Key 状态: ${cfg.configured ? '已配置（环境变量）' : '未配置（请设置 DASHSCOPE_API_KEY）'}`)
  console.log(`[AI-PoC] Base URL: ${cfg.baseUrl}`)
  console.log(`[AI-PoC] 模型白名单: ${cfg.allowedModels.join(', ')} (默认 Vision=${cfg.visionModel} | OCR=${cfg.ocrModel})`)
  console.log(`[AI-PoC] 安全护栏(持久化): 最多 ${cfg.maxCalls} 次调用 / ${cfg.maxFreeTokens} Tokens / 理论 ¥${cfg.maxBudgetCny.toFixed(2)}`)
})
