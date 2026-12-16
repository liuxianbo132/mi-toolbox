// 独立命令行对照基准脚本：对指定商品图片依次跑 A / B / C / D 四模式并输出真实 JSON 汇总
import fs from 'node:fs'
import path from 'node:path'
import { createPocEngine } from './engine.mjs'

const files = process.argv.slice(2)
if (!files.length) {
  console.error('用法: node tools/ai-recognition-poc/run-benchmark.mjs <图片路径1> [图片路径2 ...]')
  process.exit(1)
}

const engine = createPocEngine(process.env)
const results = []

for (const imgPath of files) {
  const abs = path.resolve(imgPath)
  const b64 = fs.readFileSync(abs).toString('base64')
  const name = path.basename(abs)
  for (const mode of ['A', 'B', 'C', 'D']) {
    try {
      const r = await engine.recognize({ mode, productImage: b64 })
      results.push({
        sample: name,
        mode,
        ok: true,
        durationMs: r.totalDurationMs,
        usage: r.usage,
        underOneCent: r.underOneCentTarget,
        modeD: r.modeD,
        modelsUsed: r.modelsUsed.map((m) => ({ stage: m.stage, model: m.model, durationMs: m.durationMs, tokens: m.usage.totalTokens, costCny: m.usage.totalCostCny })),
        fields: r.fields,
      })
    } catch (err) {
      results.push({
        sample: name,
        mode,
        ok: false,
        code: err?.code || 'ERR',
        error: err?.message || String(err),
      })
    }
  }
}

console.log(JSON.stringify({ config: { ...engine.getRuntimeConfig(), apiKey: undefined }, results }, null, 2))
