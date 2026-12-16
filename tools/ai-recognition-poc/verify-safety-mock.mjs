// 独立模拟安全与全模式验证脚本（使用本地 mock 上游，零真实百炼 API 调用）
// 运行：node tools/ai-recognition-poc/verify-safety-mock.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createPocEngine } from './engine.mjs'

const sampleImg = fs.readFileSync(path.resolve('assets-preview/切片白面包.png')).toString('base64')

let mockBehavior = 'ok'
let mockDelayMs = 20
let upstreamHits = 0

const mockServer = http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  upstreamHits++

  if (mockDelayMs > 0) await new Promise((r) => setTimeout(r, mockDelayMs))

  if (mockBehavior === 'arrearage') {
    res.writeHead(402, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { code: 'Arrearage', message: 'Account overdue, service suspended' } }))
    return
  }

  const isOcr = body.model === 'qwen-vl-ocr'
  const content = isOcr
    ? '蒙牛 纯牛奶\n净含量：250mL\n生产日期：2026-10-01\n保质期：180天\n6924304810672\n储存条件：常温避光'
    : JSON.stringify({
        name: '蒙牛纯牛奶',
        brand: '蒙牛',
        category: 'food',
        spec: '250mL',
        quantity: 1,
        barcode: mockBehavior === 'missing_date' ? null : '6924304810672',
        productionDate: mockBehavior === 'missing_date' ? null : '2026-10-01',
        shelfLife: '180天',
        expiryDate: null, // 留空测试后端换算
        storageCondition: '常温避光',
        rawText: '蒙牛纯牛奶 250mL',
        uncertainFields: mockBehavior === 'missing_date'
          ? [{ field: 'productionDate', reason: '模糊喷码' }]
          : [],
      })

  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({
    id: 'mock-' + upstreamHits,
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 1200, completion_tokens: isOcr ? 60 : 220, total_tokens: isOcr ? 1260 : 1420 },
  }))
})

await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve))
const { port } = mockServer.address()
const mockBaseUrl = `http://127.0.0.1:${port}/compatible-mode/v1`

function makeStateFile(tag) {
  return path.join(os.tmpdir(), `mi-poc-test-${tag}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`)
}

try {
  // 1. 白名单拦截测试（qwen3.7-flash 与 qwen-vl-plus 必须被拦截，上游 0 请求）
  {
    const stateFile = makeStateFile('whitelist')
    const engine = createPocEngine({
      DASHSCOPE_API_KEY: 'mock-key',
      DASHSCOPE_BASE_URL: mockBaseUrl,
      POC_STATE_FILE: stateFile,
    })
    const beforeHits = upstreamHits
    for (const bad of ['qwen3.7-flash', 'qwen-vl-plus', 'gpt-4o']) {
      await assert.rejects(
        () => engine.recognize({ mode: 'A', productImage: sampleImg, visionModel: bad }),
        (err) => err.code === 'MODEL_NOT_ALLOWED'
      )
    }
    assert.equal(upstreamHits, beforeHits, '非法模型不得发起任何上游请求')
    fs.rmSync(stateFile, { force: true })
  }

  // 2. A / B / C / D 四模式 + 双图上传 + 后端日期换算校验
  {
    const stateFile = makeStateFile('modes')
    const engine = createPocEngine({
      DASHSCOPE_API_KEY: 'mock-key',
      DASHSCOPE_BASE_URL: mockBaseUrl,
      POC_STATE_FILE: stateFile,
    })
    mockBehavior = 'ok'
    const resA = await engine.recognize({ mode: 'A', productImage: sampleImg, dateImage: sampleImg })
    assert.equal(resA.fields.name, '蒙牛纯牛奶')
    assert.equal(resA.fields.expiryDate, '2027-03-29', '后端应按生产当天计第1天算出 2026-10-01 + 179天 = 2027-03-29')
    assert.equal(resA.fields.expiryDateSource, 'calculated_by_backend')
    assert.equal(resA.preprocess.length, 2, '双图均应经过预处理')
    assert.equal(resA.usage.actualPayableStatus, 'free_tier_unverified')

    const resB = await engine.recognize({ mode: 'B', productImage: sampleImg })
    assert.equal(resB.fields.barcode, '6924304810672')
    assert.equal(resB.fields.productionDate, '2026-10-01')
    assert.equal(resB.fields.expiryDate, '2027-03-29')

    const resC = await engine.recognize({ mode: 'C', productImage: sampleImg, dateImage: sampleImg })
    assert.equal(resC.modelsUsed.length, 2)
    assert.equal(resC.modelsUsed[0].model, 'qwen-vl-ocr')
    assert.equal(resC.modelsUsed[1].model, 'qwen3.8-flash')

    // 模式 D 缺日期时自动触发按需 OCR 补全
    mockBehavior = 'missing_date'
    const resD = await engine.recognize({ mode: 'D', productImage: sampleImg, dateImage: sampleImg })
    assert.equal(resD.modeD.triggeredOcr, true)
    assert.equal(resD.fields.productionDate, '2026-10-01', '按需 OCR 应补齐缺失的生产日期')
    assert.equal(resD.fields.barcode, '6924304810672', '按需 OCR 应补齐缺失的条码')
    assert.equal(resD.fields.expiryDate, '2027-03-29')
    fs.rmSync(stateFile, { force: true })
  }

  // 3. 并发预算护栏 + 服务重启持久化验证
  {
    const stateFile = makeStateFile('concurrency')
    mockBehavior = 'ok'
    mockDelayMs = 80
    const beforeHits = upstreamHits
    const engine1 = createPocEngine({
      DASHSCOPE_API_KEY: 'mock-key',
      DASHSCOPE_BASE_URL: mockBaseUrl,
      POC_MAX_CALLS: '2',
      POC_STATE_FILE: stateFile,
    })
    const settled = await Promise.allSettled([
      engine1.recognize({ mode: 'A', productImage: sampleImg }),
      engine1.recognize({ mode: 'A', productImage: sampleImg }),
      engine1.recognize({ mode: 'A', productImage: sampleImg }),
      engine1.recognize({ mode: 'A', productImage: sampleImg }),
      engine1.recognize({ mode: 'A', productImage: sampleImg }),
    ])
    const okCount = settled.filter((s) => s.status === 'fulfilled').length
    const rejectedCount = settled.filter((s) => s.status === 'rejected' && s.reason.code === 'BUDGET_CALLS_EXCEEDED').length
    assert.equal(okCount, 2, '并发 5 请求在上限 2 次时应严格只放行 2 次')
    assert.equal(rejectedCount, 3, '其余 3 次必须被 BUDGET_CALLS_EXCEEDED 拦截')
    assert.equal(upstreamHits - beforeHits, 2, 'mock 上游最多只能收到 2 次真实请求')

    // 模拟服务重启：新实例读取同一个 stateFile，第 3 次调用仍须被拦截
    const engineAfterRestart = createPocEngine({
      DASHSCOPE_API_KEY: 'mock-key',
      DASHSCOPE_BASE_URL: mockBaseUrl,
      POC_MAX_CALLS: '2',
      POC_STATE_FILE: stateFile,
    })
    await assert.rejects(
      () => engineAfterRestart.recognize({ mode: 'A', productImage: sampleImg }),
      (err) => err.code === 'BUDGET_CALLS_EXCEEDED'
    )
    assert.equal(upstreamHits - beforeHits, 2, '服务重启后不得绕过持久化调用次数护栏')
    fs.rmSync(stateFile, { force: true })
  }

  // 4. 欠费/额度耗尽即时熔断 + 零自动重试 + 重启后熔断持续生效
  {
    const stateFile = makeStateFile('breaker')
    mockBehavior = 'arrearage'
    mockDelayMs = 10
    const beforeHits = upstreamHits
    const engine = createPocEngine({
      DASHSCOPE_API_KEY: 'mock-key',
      DASHSCOPE_BASE_URL: mockBaseUrl,
      POC_STATE_FILE: stateFile,
    })
    await assert.rejects(
      () => engine.recognize({ mode: 'A', productImage: sampleImg }),
      (err) => err.code === 'BILLING_OR_QUOTA_STOPPED'
    )
    assert.equal(upstreamHits - beforeHits, 1, '欠费失败时必须零自动重试（上游仅 1 次）')

    // 后续请求与服务重启后均必须直接熔断（上游仍保持 1 次）
    await assert.rejects(
      () => engine.recognize({ mode: 'B', productImage: sampleImg }),
      (err) => err.code === 'CIRCUIT_BREAKER_OPEN'
    )
    const restarted = createPocEngine({
      DASHSCOPE_API_KEY: 'mock-key',
      DASHSCOPE_BASE_URL: mockBaseUrl,
      POC_STATE_FILE: stateFile,
    })
    await assert.rejects(
      () => restarted.recognize({ mode: 'A', productImage: sampleImg }),
      (err) => err.code === 'CIRCUIT_BREAKER_OPEN'
    )
    assert.equal(upstreamHits - beforeHits, 1, '熔断触发后及重启后均不得再发出上游请求')
    fs.rmSync(stateFile, { force: true })
  }

  console.log('PASS: 零额度模拟安全测试全部通过（白名单拦截 / 四模式与双图 / 并发限流 / 重启持久化 / 欠费零重试即时熔断）')
} finally {
  mockServer.close()
}
