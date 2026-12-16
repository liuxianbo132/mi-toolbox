// 独立 AI 物品识别 PoC 引擎：白名单锁定 + 持久化并发预算护栏 + 欠费即时熔断 + A/B/C/D 四模式
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBarcodeProvider } from './barcode-provider.mjs'
import { reconcileDates, parseShelfLifeToDays } from './date-calc.mjs'
import { preprocessImage } from './preprocess.mjs'
import { ALLOWED_MODELS, isAllowedModel, estimateCallCostCny, MODEL_PRICING_CNY_PER_M } from './pricing.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_STATE_FILE = path.join(__dirname, '.poc-state.json')
const DEFAULT_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1'
const DEFAULT_VISION_MODEL = 'qwen3.8-flash'
const DEFAULT_OCR_MODEL = 'qwen-vl-ocr'

const BILLING_STOP_PATTERN = /arrear|overdue|insufficient|balance|quota|free.?tier|exhausted|allocation|欠费|余额|额度|停服|免费额度/i

const VISION_JSON_PROMPT = [
  '你是家庭库存物品识别助手。请仔细观察商品图片，提取包装上的信息，严格只输出一个合法 JSON 对象（不要 markdown 代码块、不要额外解释文字）：',
  '{',
  '  "name": "物品名称（简短明确）或 null",',
  '  "brand": "品牌名或 null",',
  '  "category": "food|medicine|daily|other 四选一，无法判断填 null",',
  '  "spec": "规格/净含量（如 250mL、500g、100抽）或 null",',
  '  "quantity": "包装件数/数量（正数或 null，看不出不要猜）",',
  '  "barcode": "包装上清晰可见的商品条形码数字（8-14位）或 null",',
  '  "productionDate": "包装上印制的生产日期 YYYY-MM-DD 或 null",',
  '  "shelfLife": "包装上印制的保质期原文（如 180天、12个月、2年）或 null",',
  '  "expiryDate": "包装上明确印制的有效期至/保质期至 YYYY-MM-DD 或 null（严禁自行推算！）",',
  '  "storageCondition": "储存条件（如 常温避光、2-6℃冷藏、阴凉干燥处）或 null",',
  '  "rawText": "图片中可见的关键印刷文字摘要或 null",',
  '  "uncertainFields": [{"field": "字段名", "reason": "无法确认的具体原因"}]',
  '}',
  '铁律：',
  '1. 严禁虚构或猜测日期、条码、规格或任何看不清的字段；无法确认必须返回 null，并在 uncertainFields 中说明原因。',
  '2. 不要替用户计算到期日期：包装没直接印“有效期至/保质期至”时，expiryDate 必须填 null（由后端根据生产日期和保质期计算）。',
  '3. category 口径：食品饮料=food；药品/保健品=medicine；洗护清洁纸品日用品=daily；其他=other。',
].join('\n')

const OCR_PROMPT = '请完整、逐行准确识别并输出图片中的所有可见文字、数字、日期（如生产日期、保质期、有效期）、规格和条形码数字，保持原样，不要编造或补全看不清的字符。'

function extractJsonObject(text) {
  if (typeof text !== 'string' || !text.trim()) return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const obj = JSON.parse(text.slice(start, end + 1))
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null
  } catch {
    return null
  }
}

function cleanStr(v, maxLen = 60) {
  if (typeof v !== 'string') return null
  const s = v.trim().slice(0, maxLen)
  if (!s || /^(null|none|n\/a|无|未知|不确定)$/i.test(s)) return null
  return s
}

function cleanBarcode(v) {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const digits = String(v).replace(/[^\d]/g, '')
  return digits.length >= 8 && digits.length <= 14 ? digits : null
}

function cleanQuantity(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 && n <= 9999 ? n : null
}

function normalizeUncertain(arr) {
  if (!Array.isArray(arr)) return []
  return arr
    .filter((item) => item && typeof item === 'object' && typeof item.field === 'string')
    .map((item) => ({
      field: String(item.field).trim().slice(0, 40),
      reason: String(item.reason || '信息不清晰或未拍到').trim().slice(0, 120),
    }))
    .slice(0, 15)
}

export function sanitizeStructuredFields(raw, fallbackRawText = null) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const category = ['food', 'medicine', 'daily', 'other'].includes(src.category) ? src.category : null
  const shelfLife = cleanStr(src.shelfLife, 40)
  const dateInfo = reconcileDates({
    productionDate: cleanStr(src.productionDate, 20),
    expiryDate: cleanStr(src.expiryDate, 20),
    shelfLife,
    shelfLifeDays: typeof src.shelfLifeDays === 'number' ? src.shelfLifeDays : parseShelfLifeToDays(shelfLife),
  })
  return {
    name: cleanStr(src.name, 50),
    brand: cleanStr(src.brand, 40),
    category,
    spec: cleanStr(src.spec, 40),
    quantity: cleanQuantity(src.quantity),
    barcode: cleanBarcode(src.barcode),
    productionDate: dateInfo.productionDate,
    shelfLife,
    shelfLifeDays: dateInfo.shelfLifeDays,
    expiryDate: dateInfo.expiryDate,
    expiryDateSource: dateInfo.expiryDateSource,
    storageCondition: cleanStr(src.storageCondition, 80),
    rawText: cleanStr(src.rawText, 1200) || cleanStr(fallbackRawText, 1200),
    uncertainFields: normalizeUncertain(src.uncertainFields),
  }
}

export function parseFieldsFromOcrOnly(ocrText) {
  const text = typeof ocrText === 'string' ? ocrText.trim() : ''
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const uncertainFields = []

  const barcodeMatch = /\b(69\d{11}|\d{13}|\d{8})\b/.exec(text.replace(/\s+/g, ' '))
  const barcode = barcodeMatch ? barcodeMatch[1] : null

  const specMatch = /(?:净含量|规格)[：:\s]*([0-9.]+\s*(?:ml|mL|ML|L|l|g|kg|克|千克|毫升|升|片|粒|袋|抽|张|支|瓶|盒)(?:[*×xX]\d+)?)/.exec(text)
    || /\b([0-9.]+\s*(?:ml|mL|ML|g|kg|克|毫升|升|片|粒|抽))\b/.exec(text)
  const spec = specMatch ? specMatch[1].trim() : null

  const shelfMatch = /(?:保质期|有效期)[：:\s]*(\d{1,4}\s*(?:天|日|个?月|年))/.exec(text)
  const shelfLife = shelfMatch ? shelfMatch[1].replace(/\s+/g, '') : null

  const storageMatch = /(?:贮存|储存|保存|储藏)(?:条件|方法|方式)?[：:\s]*([^\n。；;]{2,40})/.exec(text)
  const storageCondition = storageMatch ? storageMatch[1].trim() : null

  const toIso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const prodMatch = /(?:生产日期|制造日期|PROD|MFG)[：:\s]*((?:20\d{2})[./\-年](\d{1,2})[./\-月](\d{1,2}))/i.exec(text)
  const productionDate = prodMatch ? toIso(prodMatch[1].slice(0, 4), prodMatch[2], prodMatch[3]) : null

  const expMatch = /(?:有效期至|保质期至|失效日期|EXP|BEST\s*BEFORE)[：:\s]*((?:20\d{2})[./\-年](\d{1,2})[./\-月](\d{1,2}))/i.exec(text)
  const expiryDate = expMatch ? toIso(expMatch[1].slice(0, 4), expMatch[2], expMatch[3]) : null

  let category = null
  if (/国药准字|OTC|适应症|用法用量|胶囊|片剂|口服液|软膏/.test(text)) category = 'medicine'
  else if (/配料表|营养成分|能量|蛋白质|净含量.*(?:ml|mL|g|克|毫升)|牛奶|酸奶|饼干|饮品/.test(text)) category = 'food'
  else if (/洗发|沐浴|洗衣|抽纸|卫生纸|牙膏|湿巾|清洁/.test(text)) category = 'daily'

  const candidateName = lines.find((l) => l.length >= 2 && l.length <= 24 && !/^(生产日期|保质期|净含量|配料|营养|条码|http|\d+$)/.test(l)) || null
  if (!candidateName) uncertainFields.push({ field: 'name', reason: '纯 OCR 未检测到清晰商品标题行' })
  uncertainFields.push({ field: 'brand', reason: '纯 OCR 模式无语义理解，无法可靠区分品牌与品名' })
  if (!category) uncertainFields.push({ field: 'category', reason: '纯 OCR 未匹配到明确品类关键词' })
  if (!productionDate) uncertainFields.push({ field: 'productionDate', reason: '纯 OCR 未识别到带标签的生产日期' })
  if (!expiryDate && !shelfLife) uncertainFields.push({ field: 'expiryDate', reason: '纯 OCR 未识别到有效期或保质期' })

  return sanitizeStructuredFields({
    name: candidateName,
    brand: null,
    category,
    spec,
    quantity: null,
    barcode,
    productionDate,
    shelfLife,
    expiryDate,
    storageCondition,
    rawText: text,
    uncertainFields,
  }, text)
}

function createInitialState() {
  return {
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    totalRuns: 0,
    totalApiCalls: 0,
    failedCalls: 0,
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    totalTokens: 0,
    totalTheoreticalCostCny: 0,
    byModel: {
      'qwen3.8-flash': { calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, theoreticalCostCny: 0 },
      'qwen-vl-ocr': { calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, theoreticalCostCny: 0 },
    },
    circuitBreaker: {
      tripped: false,
      code: null,
      reason: null,
      trippedAt: null,
    },
  }
}

function loadPersistedState(stateFile) {
  try {
    if (fs.existsSync(stateFile)) {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
      return {
        ...createInitialState(),
        ...parsed,
        byModel: { ...createInitialState().byModel, ...(parsed.byModel || {}) },
        circuitBreaker: { ...createInitialState().circuitBreaker, ...(parsed.circuitBreaker || {}) },
      }
    }
  } catch {
    // 损坏时退回初始态
  }
  return createInitialState()
}

function savePersistedState(stateFile, state) {
  try {
    state.updatedAt = new Date().toISOString()
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8')
  } catch {
    // 持久化失败不泄露密钥
  }
}

export function createPocEngine(env = process.env) {
  const barcodeProvider = createBarcodeProvider()
  // 当前阶段以免费额度 Token 上限与调用次数护栏为主，不以充值余额作预算
  const maxFreeTokens = Number(env.POC_MAX_FREE_TOKENS || 200_000)
  const maxCalls = Number(env.POC_MAX_CALLS || 100)
  const maxTheoreticalCny = Number(env.POC_MAX_BUDGET_CNY || 2.0)
  const timeoutMs = Number(env.POC_TIMEOUT_MS || 25000)
  const stateFile = env.POC_STATE_FILE || DEFAULT_STATE_FILE

  const state = loadPersistedState(stateFile)
  // 并发预占计数：防止并发请求同时绕过配额上限
  let inFlightCalls = 0

  function assertAllowedModel(modelId) {
    if (!isAllowedModel(modelId)) {
      throw Object.assign(
        new Error(`安全拦截：模型 "${modelId}" 不在允许白名单内。当前仅允许调用 ${ALLOWED_MODELS.join(' / ')}，禁止回退到 qwen3.7-flash 或其他未确认模型。`),
        { code: 'MODEL_NOT_ALLOWED', status: 403 }
      )
    }
  }

  function getRuntimeConfig() {
    const apiKey = (env.DASHSCOPE_API_KEY || '').trim()
    const baseUrl = (env.DASHSCOPE_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, '')
    const visionModel = (env.POC_VISION_MODEL || DEFAULT_VISION_MODEL).trim()
    const ocrModel = (env.POC_OCR_MODEL || DEFAULT_OCR_MODEL).trim()
    let hostDisplay = baseUrl
    try { hostDisplay = new URL(baseUrl).host } catch { /* ignore */ }
    return {
      configured: Boolean(apiKey),
      apiKey,
      baseUrl,
      hostDisplay,
      allowedModels: ALLOWED_MODELS,
      visionModel: isAllowedModel(visionModel) ? visionModel : DEFAULT_VISION_MODEL,
      ocrModel: isAllowedModel(ocrModel) ? ocrModel : DEFAULT_OCR_MODEL,
      maxFreeTokens,
      maxCalls,
      maxBudgetCny: maxTheoreticalCny,
      timeoutMs,
      pricingTable: MODEL_PRICING_CNY_PER_M,
      circuitBreaker: { ...state.circuitBreaker },
      stats: {
        ...state,
        inFlightCalls,
        totalCostCny: Number(state.totalTheoreticalCostCny.toFixed(6)),
        totalTheoreticalCostCny: Number(state.totalTheoreticalCostCny.toFixed(6)),
        actualPayableLabel: '免费额度优先抵扣（实际账单待阿里云控制台核实）',
      },
    }
  }

  function reserveQuota() {
    if (state.circuitBreaker.tripped) {
      throw Object.assign(
        new Error(`费用熔断已触发（${state.circuitBreaker.reason}），已停止所有后续 API 调用。请先前往阿里云控制台核对免费额度与账单。`),
        { code: 'CIRCUIT_BREAKER_OPEN', status: 402 }
      )
    }
    if (state.totalApiCalls >= maxCalls) {
      throw Object.assign(
        new Error(`已达到本次 PoC 调用次数硬上限（${maxCalls} 次，含并发中 ${inFlightCalls} 次），已停止继续调用。`),
        { code: 'BUDGET_CALLS_EXCEEDED', status: 429 }
      )
    }
    if (state.totalTokens >= maxFreeTokens) {
      throw Object.assign(
        new Error(`已达到本次 PoC 免费额度 Token 安全护栏（${maxFreeTokens} Tokens），已停止继续调用。`),
        { code: 'FREE_TOKEN_GUARD_EXCEEDED', status: 429 }
      )
    }
    if (state.totalTheoreticalCostCny >= maxTheoreticalCny) {
      throw Object.assign(
        new Error(`已达到理论费用护栏（¥${maxTheoreticalCny.toFixed(2)}），已停止继续调用。`),
        { code: 'BUDGET_COST_EXCEEDED', status: 429 }
      )
    }
    inFlightCalls++
  }

  function tripCircuitBreaker(code, reason) {
    state.circuitBreaker = {
      tripped: true,
      code,
      reason,
      trippedAt: new Date().toISOString(),
    }
    savePersistedState(stateFile, state)
  }

  async function invokeChatCompletion({ model, contentParts, expectJson = false }) {
    assertAllowedModel(model)
    const cfg = getRuntimeConfig()
    if (!cfg.configured) {
      throw Object.assign(new Error('未检测到环境变量 DASHSCOPE_API_KEY，请先在后端环境变量配置后再试。'), { code: 'API_KEY_MISSING', status: 503 })
    }
    reserveQuota()

    const endpoint = cfg.baseUrl.endsWith('/chat/completions')
      ? cfg.baseUrl
      : `${cfg.baseUrl}/chat/completions`

    const body = {
      model,
      temperature: 0.1,
      messages: [{ role: 'user', content: contentParts }],
    }
    if (expectJson) {
      body.response_format = { type: 'json_object' }
      if (env.POC_ENABLE_THINKING !== '1') {
        body.enable_thinking = false
      }
    }

    const t0 = performance.now()
    state.totalApiCalls++
    savePersistedState(stateFile, state)

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${cfg.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
      const durationMs = Math.round(performance.now() - t0)
      const rawBodyText = await response.text()

      if (!response.ok) {
        state.failedCalls++
        let errCode = `HTTP_${response.status}`
        let errDetail = `HTTP ${response.status}`
        try {
          const parsedErr = JSON.parse(rawBodyText)
          errCode = parsedErr?.error?.code || parsedErr?.code || errCode
          errDetail = parsedErr?.error?.message || parsedErr?.message || errDetail
        } catch { /* ignore */ }

        // 遇到欠费、免费额度耗尽或账户受限错误，立即持久化熔断并终止后续请求
        if (response.status === 402 || response.status === 403 || response.status === 429 || BILLING_STOP_PATTERN.test(`${errCode} ${errDetail}`)) {
          tripCircuitBreaker(errCode, `上游返回 ${response.status} (${errCode}): ${errDetail}`)
        } else {
          savePersistedState(stateFile, state)
        }
        // 严禁重试：一次失败直接返回
        throw Object.assign(new Error(`模型 ${model} 调用失败：${errDetail}`), {
          code: state.circuitBreaker.tripped ? 'BILLING_OR_QUOTA_STOPPED' : 'UPSTREAM_ERROR',
          upstreamCode: errCode,
          status: response.status >= 500 ? 502 : response.status,
          durationMs,
        })
      }

      const payload = JSON.parse(rawBodyText)
      const msgContent = payload?.choices?.[0]?.message?.content
      const text = typeof msgContent === 'string'
        ? msgContent
        : Array.isArray(msgContent)
          ? msgContent.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('')
          : ''

      const usage = payload?.usage || {}
      const cost = estimateCallCostCny(model, usage)

      state.totalPromptTokens += cost.promptTokens
      state.totalCompletionTokens += cost.completionTokens
      state.totalTokens += cost.totalTokens
      state.totalTheoreticalCostCny = Number((state.totalTheoreticalCostCny + cost.theoreticalCostCny).toFixed(6))
      if (!state.byModel[model]) {
        state.byModel[model] = { calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, theoreticalCostCny: 0 }
      }
      state.byModel[model].calls++
      state.byModel[model].promptTokens += cost.promptTokens
      state.byModel[model].completionTokens += cost.completionTokens
      state.byModel[model].totalTokens += cost.totalTokens
      state.byModel[model].theoreticalCostCny = Number((state.byModel[model].theoreticalCostCny + cost.theoreticalCostCny).toFixed(6))
      savePersistedState(stateFile, state)

      return {
        model,
        durationMs,
        text,
        usage: cost,
        rawResponseId: payload?.id || null,
      }
    } catch (err) {
      if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        state.failedCalls++
        savePersistedState(stateFile, state)
        throw Object.assign(new Error(`模型 ${model} 请求超时（>${timeoutMs}ms），未自动重试。`), {
          code: 'UPSTREAM_TIMEOUT',
          status: 504,
          durationMs: Math.round(performance.now() - t0),
        })
      }
      throw err
    } finally {
      inFlightCalls = Math.max(0, inFlightCalls - 1)
    }
  }

  function buildOcrImagePart(dataUri) {
    return {
      type: 'image_url',
      image_url: { url: dataUri },
      min_pixels: 32 * 32 * 4,
      max_pixels: 32 * 32 * 2048,
    }
  }

  function buildVisionImagePart(dataUri) {
    return {
      type: 'image_url',
      image_url: { url: dataUri },
    }
  }

  async function recognize({ mode = 'A', productImage, dateImage = null, visionModel, ocrModel }) {
    const normalizedMode = ['A', 'B', 'C', 'D'].includes(String(mode).toUpperCase())
      ? String(mode).toUpperCase()
      : 'A'
    const cfg = getRuntimeConfig()
    const activeVisionModel = (visionModel || cfg.visionModel).trim()
    const activeOcrModel = (ocrModel || cfg.ocrModel).trim()

    // 入口即做白名单强校验（禁止非法模型或回退到 qwen3.7-flash）
    if (normalizedMode !== 'B') assertAllowedModel(activeVisionModel)
    if (normalizedMode !== 'A') assertAllowedModel(activeOcrModel)

    if (!productImage) {
      throw Object.assign(new Error('请先上传商品正面照片'), { code: 'IMAGE_REQUIRED', status: 400 })
    }

    const totalStart = performance.now()
    const preprocessStats = []
    const steps = []

    const mainVisionImg = await preprocessImage(productImage, normalizedMode === 'B' ? 'ocr' : 'vision')
    preprocessStats.push({ role: 'product', ...mainVisionImg.stats })

    let dateOcrImg = null
    if (dateImage) {
      dateOcrImg = await preprocessImage(dateImage, 'ocr')
      preprocessStats.push({ role: 'dateCloseup', ...dateOcrImg.stats })
    }

    let finalFields = null
    let rawModelOutput = {}
    let modeDTriggeredOcr = false
    let modeDTriggerReason = null

    if (normalizedMode === 'A') {
      const parts = [
        { type: 'text', text: VISION_JSON_PROMPT },
        buildVisionImagePart(mainVisionImg.dataUri),
      ]
      if (dateOcrImg) parts.push(buildVisionImagePart(dateOcrImg.dataUri))
      const call = await invokeChatCompletion({ model: activeVisionModel, contentParts: parts, expectJson: true })
      steps.push({ stage: 'vision_only', ...call })
      const parsed = extractJsonObject(call.text)
      finalFields = sanitizeStructuredFields(parsed, null)
      rawModelOutput = { visionText: call.text, parsedJson: parsed }
    } else if (normalizedMode === 'B') {
      const parts = [
        buildOcrImagePart(mainVisionImg.dataUri),
        ...(dateOcrImg ? [buildOcrImagePart(dateOcrImg.dataUri)] : []),
        { type: 'text', text: OCR_PROMPT },
      ]
      const call = await invokeChatCompletion({ model: activeOcrModel, contentParts: parts, expectJson: false })
      steps.push({ stage: 'ocr_only', ...call })
      finalFields = parseFieldsFromOcrOnly(call.text)
      rawModelOutput = { ocrText: call.text }
    } else if (normalizedMode === 'C') {
      const mainOcrImg = await preprocessImage(productImage, 'ocr')
      const ocrParts = [
        buildOcrImagePart(mainOcrImg.dataUri),
        ...(dateOcrImg ? [buildOcrImagePart(dateOcrImg.dataUri)] : []),
        { type: 'text', text: OCR_PROMPT },
      ]
      const ocrCall = await invokeChatCompletion({ model: activeOcrModel, contentParts: ocrParts, expectJson: false })
      steps.push({ stage: 'ocr_extract', ...ocrCall })

      const fusionPrompt = [
        VISION_JSON_PROMPT,
        '',
        '【以下为专业 OCR 逐字提取的包装印刷原文，请与图片交叉核对，尤其注意生产日期、保质期、规格和条形码】：',
        ocrCall.text.slice(0, 2000),
      ].join('\n')
      const visionParts = [
        { type: 'text', text: fusionPrompt },
        buildVisionImagePart(mainVisionImg.dataUri),
        ...(dateOcrImg ? [buildVisionImagePart(dateOcrImg.dataUri)] : []),
      ]
      const visionCall = await invokeChatCompletion({ model: activeVisionModel, contentParts: visionParts, expectJson: true })
      steps.push({ stage: 'vision_fusion', ...visionCall })
      const parsed = extractJsonObject(visionCall.text)
      finalFields = sanitizeStructuredFields(parsed, ocrCall.text)
      rawModelOutput = { ocrText: ocrCall.text, visionText: visionCall.text, parsedJson: parsed }
    } else if (normalizedMode === 'D') {
      const firstParts = [
        { type: 'text', text: VISION_JSON_PROMPT },
        buildVisionImagePart(mainVisionImg.dataUri),
        ...(dateOcrImg ? [buildVisionImagePart(dateOcrImg.dataUri)] : []),
      ]
      const firstCall = await invokeChatCompletion({ model: activeVisionModel, contentParts: firstParts, expectJson: true })
      steps.push({ stage: 'vision_first', ...firstCall })
      const firstParsed = extractJsonObject(firstCall.text)
      const firstFields = sanitizeStructuredFields(firstParsed, null)

      const reasons = []
      if (!firstFields.productionDate && !firstFields.expiryDate) reasons.push('缺少生产日期与到期日期')
      if (!firstFields.barcode) reasons.push('缺少商品条形码')
      if (firstFields.uncertainFields.length > 0) reasons.push(`存在 ${firstFields.uncertainFields.length} 项待确认字段`)
      if (dateOcrImg && !firstFields.productionDate) reasons.push('已提供日期特写但未读出生产日期')

      if (reasons.length > 0) {
        modeDTriggeredOcr = true
        modeDTriggerReason = reasons.join('；')
        const targetOcrImg = dateOcrImg || (await preprocessImage(productImage, 'ocr'))
        const ocrParts = [
          buildOcrImagePart(targetOcrImg.dataUri),
          { type: 'text', text: OCR_PROMPT },
        ]
        const ocrCall = await invokeChatCompletion({ model: activeOcrModel, contentParts: ocrParts, expectJson: false })
        steps.push({ stage: 'ocr_on_demand', ...ocrCall })

        const ocrHints = parseFieldsFromOcrOnly(ocrCall.text)
        const mergedRaw = {
          ...firstFields,
          barcode: firstFields.barcode || ocrHints.barcode,
          productionDate: firstFields.productionDate || ocrHints.productionDate,
          shelfLife: firstFields.shelfLife || ocrHints.shelfLife,
          expiryDate: firstFields.expiryDateSource === 'model_direct' ? firstFields.expiryDate : ocrHints.expiryDate,
          spec: firstFields.spec || ocrHints.spec,
          storageCondition: firstFields.storageCondition || ocrHints.storageCondition,
          rawText: [firstFields.rawText, ocrCall.text].filter(Boolean).join('\n---\n'),
        }
        finalFields = sanitizeStructuredFields(mergedRaw, ocrCall.text)
        rawModelOutput = {
          visionText: firstCall.text,
          parsedJson: firstParsed,
          ocrText: ocrCall.text,
          onDemandOcrTriggered: true,
          onDemandOcrReason: modeDTriggerReason,
        }
      } else {
        finalFields = firstFields
        rawModelOutput = {
          visionText: firstCall.text,
          parsedJson: firstParsed,
          onDemandOcrTriggered: false,
          onDemandOcrReason: '首轮通用视觉已完整识别核心字段，跳过 OCR',
        }
      }
    }

    const barcodeLookup = await barcodeProvider.lookup(finalFields.barcode)
    const totalDurationMs = Math.round(performance.now() - totalStart)

    const summaryUsage = steps.reduce(
      (acc, s) => {
        acc.promptTokens += s.usage.promptTokens
        acc.completionTokens += s.usage.completionTokens
        acc.totalTokens += s.usage.totalTokens
        acc.theoreticalCostCny = Number((acc.theoreticalCostCny + s.usage.theoreticalCostCny).toFixed(6))
        acc.totalCostCny = acc.theoreticalCostCny
        return acc
      },
      {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        theoreticalCostCny: 0,
        totalCostCny: 0,
        actualPayableCny: null,
        actualPayableStatus: 'free_tier_unverified',
        actualPayableLabel: '免费额度优先抵扣（实际账单待阿里云控制台核实）',
      }
    )

    state.totalRuns++
    savePersistedState(stateFile, state)

    return {
      ok: true,
      mode: normalizedMode,
      modelsUsed: steps.map((s) => ({ stage: s.stage, model: s.model, durationMs: s.durationMs, usage: s.usage })),
      modeD: normalizedMode === 'D' ? { triggeredOcr: modeDTriggeredOcr, reason: modeDTriggerReason } : null,
      totalDurationMs,
      usage: summaryUsage,
      underOneCentTarget: summaryUsage.theoreticalCostCny < 0.01,
      fields: finalFields,
      barcodeLookup,
      preprocess: preprocessStats,
      raw: rawModelOutput,
      sessionStats: getRuntimeConfig().stats,
    }
  }

  return { getRuntimeConfig, recognize, invokeChatCompletion }
}
