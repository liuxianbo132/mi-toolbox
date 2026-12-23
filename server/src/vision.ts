import type { FastifyInstance, FastifyRequest } from 'fastify'
import sharp from 'sharp'

export interface VisionConfig {
  provider: 'openai' | 'gemini'
  apiKey: string
  baseUrl: string
  model: string
  ocrModel: string
  allowedModels: string[]
  enableThinking: boolean
  timeoutMs: number
  dailyQuota: number
}

export interface VisionQueryable {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>>; rowCount?: number | null }>
}

export function readVisionDailyQuota(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.MI_VISION_DAILY_QUOTA
  if (raw === undefined || raw.trim() === '') return 15
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) throw new Error('Invalid MI_VISION_DAILY_QUOTA')
  const quota = Number(trimmed)
  if (!Number.isSafeInteger(quota) || quota < 0 || quota > 1000) {
    throw new Error('Invalid MI_VISION_DAILY_QUOTA')
  }
  return quota
}

export function getShanghaiDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export async function getVisionDailyUsed(
  db: VisionQueryable,
  userId: string,
  usageDay: string = getShanghaiDateString(),
): Promise<number> {
  const { rows } = await db.query(
    'SELECT used_count FROM mi_local.vision_daily_usage WHERE user_id = $1 AND usage_day = $2::date',
    [userId, usageDay],
  )
  return rows.length > 0 ? Number(rows[0].used_count ?? 0) : 0
}

export async function consumeVisionDailyQuota(
  db: VisionQueryable,
  userId: string,
  dailyQuota: number,
  usageDay: string = getShanghaiDateString(),
): Promise<{ allowed: boolean; usedToday: number; remainingToday: number }> {
  if (dailyQuota <= 0) {
    return { allowed: true, usedToday: 0, remainingToday: 0 }
  }
  const { rows } = await db.query(
    `INSERT INTO mi_local.vision_daily_usage (user_id, usage_day, used_count, updated_at)
     VALUES ($1, $2::date, 1, now())
     ON CONFLICT (user_id, usage_day)
     DO UPDATE SET used_count = mi_local.vision_daily_usage.used_count + 1, updated_at = now()
     WHERE mi_local.vision_daily_usage.used_count < $3
     RETURNING used_count`,
    [userId, usageDay, dailyQuota],
  )
  if (rows.length === 0) {
    return { allowed: false, usedToday: dailyQuota, remainingToday: 0 }
  }
  const usedToday = Number(rows[0].used_count ?? 1)
  return { allowed: true, usedToday, remainingToday: Math.max(0, dailyQuota - usedToday) }
}

export async function refundVisionDailyQuota(
  db: VisionQueryable,
  userId: string,
  usageDay: string = getShanghaiDateString(),
): Promise<void> {
  await db.query(
    `UPDATE mi_local.vision_daily_usage
     SET used_count = GREATEST(0, used_count - 1), updated_at = now()
     WHERE user_id = $1 AND usage_day = $2::date`,
    [userId, usageDay],
  )
}

export interface UncertainField {
  field: string
  reason: string
}

export interface RecognizedItem {
  name: string | null
  category: 'food' | 'medicine' | 'daily' | 'other' | null
  brand: string | null
  spec: string | null
  unit: string | null
  quantity: number | null
  barcode: string | null
  expiryDate: string | null
  productionDate: string | null
  shelfLifeDays: number | null
  storageCondition: string | null
  noExpiry: boolean
  uncertainFields: UncertainField[]
}

const DEFAULT_ALLOWED_OPENAI_MODELS = ['qwen3.8-flash', 'qwen-vl-ocr']
const BILLING_STOP_PATTERN = /arrear|overdue|insufficient|balance|quota|free.?tier|exhausted|allocation|欠费|余额|额度|停服|免费额度/i

const VISION_PROMPT = [
  '你是家庭库存物品识别助手。识别图片中的商品或物品，严格只输出一个合法 JSON 对象（不要 markdown 代码块、不要多余文字）：',
  '{"name":"家庭日常通用物品名或null","category":"food|medicine|daily|other 四选一或null","brand":"品牌名或null","spec":"规格如250ml或null","unit":"常见单位如盒/瓶/袋/支/罐/个或null","quantity":包装件数正数或null,"barcode":"8-14位条码数字或null","expiryDate":"包装直接印制的有效期至YYYY-MM-DD或null","productionDate":"生产日期YYYY-MM-DD或null","shelfLifeDays":保质期整数天数或null,"storageCondition":"储存条件或null","noExpiry":true或false,"uncertainFields":[{"field":"字段名","reason":"无法确认的原因"}]}',
  '铁律：',
  '1. name 命名规范：必须使用家庭日常好搜、通俗易懂的通用物品名称（如「保温杯」「纯牛奶」「精华液」「洗发水」「布洛芬片」），严禁直接照抄商品营销花名或系列昵称（例如把「轻弹杯」规范为「保温杯」，把「小棕瓶」规范为「精华液」）；品牌单独放 brand，不要把营销词当品名。',
  '2. category：食品饮料=food；药品保健品=medicine；洗护清洁纸品日用品=daily；其余=other。',
  '3. noExpiry：仅当物品明确属于无保质期耐用品（如保温杯/水杯、餐具、毛巾、收纳盒、工具等）时填 true；食品、饮料、药品、护肤洗护等消费品一律填 false。',
  '4. 看不清或置信度低的字段必须填 null，严禁猜测或编造日期、条码、规格。',
  '5. expiryDate：仅在包装明确印有有效期至/保质期至时填写，不要自行换算（后端会自动按生产日期+保质期计算）。',
  '6. shelfLifeDays：印「X天」填X；印「X个月」按30*X换算；印「X年」按365*X换算。',
].join('\n')

const OCR_PROMPT = '请仅输出图片中可见的纯文字、数字、日期（生产日期、保质期、有效期）、规格和条形码数字；每行一条，严禁输出任何坐标框数字。'

export function readVisionConfig(env: NodeJS.ProcessEnv = process.env): VisionConfig | null {
  const rawProvider = (env.MI_VISION_PROVIDER || '').trim().toLowerCase()
  const apiKey = (env.MI_VISION_API_KEY || '').trim()
  if (!rawProvider || !apiKey) return null
  if (rawProvider !== 'openai' && rawProvider !== 'gemini') return null
  const timeoutRaw = Number(env.MI_VISION_TIMEOUT_MS || 25000)
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 3000 && timeoutRaw <= 60000 ? timeoutRaw : 25000
  const enableThinking = (env.MI_VISION_ENABLE_THINKING || '').trim() === '1'
  const dailyQuota = readVisionDailyQuota(env)

  if (rawProvider === 'gemini') {
    const model = (env.MI_VISION_MODEL || 'gemini-2.5-flash').trim()
    const allowedModels = (env.MI_VISION_ALLOWED_MODELS || model)
      .split(',').map((s) => s.trim()).filter(Boolean)
    return {
      provider: 'gemini',
      apiKey,
      baseUrl: (env.MI_VISION_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, ''),
      model,
      ocrModel: model,
      allowedModels,
      enableThinking,
      timeoutMs,
      dailyQuota,
    }
  }

  const rawBase = (env.MI_VISION_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/+$/, '')
  const baseUrl = rawBase.endsWith('/chat/completions') ? rawBase : `${rawBase}/chat/completions`
  const model = (env.MI_VISION_MODEL || 'qwen3.8-flash').trim()
  const ocrModel = (env.MI_VISION_OCR_MODEL || 'qwen-vl-ocr').trim()
  const allowedModels = (env.MI_VISION_ALLOWED_MODELS || DEFAULT_ALLOWED_OPENAI_MODELS.join(','))
    .split(',').map((s) => s.trim()).filter(Boolean)

  return {
    provider: 'openai',
    apiKey,
    baseUrl,
    model,
    ocrModel,
    allowedModels,
    enableThinking,
    timeoutMs,
    dailyQuota,
  }
}

function isValidIsoDate(value: unknown, allowFuture: boolean): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (year < 1900 || year > 2100) return false
  const d = new Date(Date.UTC(year, month - 1, day))
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return false
  if (!allowFuture) {
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    if (value > today) return false
  }
  return true
}

function calcExpiryDate(productionDate: string, shelfLifeDays: number): string | null {
  const [y, m, d] = productionDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + shelfLifeDays - 1)
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

function cleanText(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().slice(0, maxLen)
  if (!trimmed || /^(null|none|n\/a|无|未知|不确定)$/i.test(trimmed)) return null
  return trimmed
}

function cleanBarcode(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const digits = String(value).replace(/[^\d]/g, '')
  return digits.length >= 8 && digits.length <= 14 ? digits : null
}

// 清洗 qwen-vl-ocr 可能返回的坐标框前缀（如 "436,628,73,325,87,纯牛奶" -> "纯牛奶"）
export function stripOcrCoordinates(text: string): string {
  if (!text) return ''
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^(?:\d{1,4}\s*,\s*){3,}\d{1,4}$/.test(line))
    .map((line) => line.replace(/^\s*(?:\d{1,4}\s*,\s*){4,5}/, '').trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .slice(0, 2000)
}

export function extractJsonObject(text: string): Record<string, unknown> | null {
  if (!text) return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(text.slice(start, end + 1))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function sanitizeRecognized(raw: Record<string, unknown> | null): RecognizedItem {
  const out: RecognizedItem = {
    name: null,
    category: null,
    brand: null,
    spec: null,
    unit: null,
    quantity: null,
    barcode: null,
    expiryDate: null,
    productionDate: null,
    shelfLifeDays: null,
    storageCondition: null,
    noExpiry: false,
    uncertainFields: [],
  }
  if (!raw) return out
  out.name = cleanText(raw.name, 40)
  if (raw.category === 'food' || raw.category === 'medicine' || raw.category === 'daily' || raw.category === 'other') {
    out.category = raw.category
  }
  out.brand = cleanText(raw.brand, 30)
  out.spec = cleanText(raw.spec, 30)
  out.unit = cleanText(raw.unit, 12)
  out.barcode = cleanBarcode(raw.barcode)
  out.storageCondition = cleanText(raw.storageCondition, 60)

  const qty = Number(raw.quantity)
  if (raw.quantity !== null && raw.quantity !== undefined && raw.quantity !== '' && Number.isFinite(qty) && qty > 0 && qty <= 9999) {
    out.quantity = qty
  }

  if (isValidIsoDate(raw.expiryDate, true)) out.expiryDate = raw.expiryDate
  if (isValidIsoDate(raw.productionDate, false)) out.productionDate = raw.productionDate
  const rawDays = raw.shelfLifeDays
  if (typeof rawDays === 'number' || (typeof rawDays === 'string' && /^\d+$/.test(rawDays.trim()))) {
    const days = Number(rawDays)
    if (Number.isInteger(days) && days >= 1 && days <= 3650) {
      out.shelfLifeDays = days
    }
  }
  // 后端统一按「生产当天计第 1 天」换算到期日（仅当模型未直接读出有效期时）
  if (!out.expiryDate && out.productionDate && out.shelfLifeDays) {
    out.expiryDate = calcExpiryDate(out.productionDate, out.shelfLifeDays)
  }
  // 耐用品无到期日双保险：食品与药品一律不允许自动标记 noExpiry
  out.noExpiry = raw.noExpiry === true && !out.expiryDate && !out.productionDate && !out.shelfLifeDays
    && out.category !== 'food' && out.category !== 'medicine'
  if (Array.isArray(raw.uncertainFields)) {
    out.uncertainFields = raw.uncertainFields
      .filter((x): x is { field: string; reason?: string } => Boolean(x && typeof x === 'object' && typeof (x as { field?: unknown }).field === 'string'))
      .map((x) => ({
        field: x.field.trim().slice(0, 32),
        reason: String(x.reason || '信息不清晰').trim().slice(0, 80),
      }))
      .slice(0, 10)
  }
  return out
}

async function normalizeBase64Image(rawBase64: unknown, maxSide: number, quality: number): Promise<string> {
  if (typeof rawBase64 !== 'string' || !rawBase64.length || rawBase64.length > 5600000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(rawBase64)) {
    throw Object.assign(new Error('请上传有效的商品图片'), { statusCode: 400, code: 'INVALID_IMAGE' })
  }
  const bytes = Buffer.from(rawBase64, 'base64')
  if (bytes.length > 4 * 1024 * 1024) {
    throw Object.assign(new Error('图片不能超过 4 MB，请重新拍摄'), { statusCode: 422, code: 'INVALID_IMAGE' })
  }
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  const isPng = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
  const isWebp = bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  if (!isJpeg && !isPng && !isWebp) {
    throw Object.assign(new Error('仅支持 JPG、PNG 或 WebP 图片'), { statusCode: 422, code: 'INVALID_IMAGE' })
  }
  const normalized = await sharp(bytes, { limitInputPixels: 20000000, failOn: 'warning' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality })
    .toBuffer()
  return normalized.toString('base64')
}

async function callOpenAiCompatible(
  config: VisionConfig,
  model: string,
  contentParts: unknown[],
  expectJson: boolean
): Promise<string> {
  if (!config.allowedModels.includes(model)) {
    throw Object.assign(new Error('识图模型未在白名单中'), { statusCode: 403, code: 'MODEL_NOT_ALLOWED' })
  }
  const body: Record<string, unknown> = {
    model,
    temperature: 0.1,
    messages: [{ role: 'user', content: contentParts }],
  }
  if (expectJson) {
    body.response_format = { type: 'json_object' }
    if (!config.enableThinking) {
      body.enable_thinking = false
    }
  }
  const response = await fetch(config.baseUrl, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(config.timeoutMs),
  })
  const rawText = await response.text()
  if (!response.ok) {
    const billingStop = response.status === 402 || response.status === 403 || response.status === 429 || BILLING_STOP_PATTERN.test(rawText)
    throw Object.assign(new Error(`VISION_UPSTREAM_${response.status}`), {
      statusCode: billingStop ? 503 : 502,
      code: billingStop ? 'VISION_QUOTA_STOPPED' : 'VISION_UNAVAILABLE',
      tripBreaker: billingStop,
    })
  }
  const payload = JSON.parse(rawText) as { choices?: Array<{ message?: { content?: unknown } }> }
  const content = payload?.choices?.[0]?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map(part => (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string' ? part.text : '')).join('')
  }
  return ''
}

async function callGeminiNative(config: VisionConfig, jpegBase64: string, dateJpegBase64?: string): Promise<string> {
  const url = `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent`
  const parts: unknown[] = [
    { text: VISION_PROMPT },
    { inline_data: { mime_type: 'image/jpeg', data: jpegBase64 } },
  ]
  if (dateJpegBase64) parts.push({ inline_data: { mime_type: 'image/jpeg', data: dateJpegBase64 } })
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'x-goog-api-key': config.apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0.1 },
    }),
    signal: AbortSignal.timeout(config.timeoutMs),
  })
  const rawText = await response.text()
  if (!response.ok) {
    const billingStop = response.status === 402 || response.status === 403 || response.status === 429 || BILLING_STOP_PATTERN.test(rawText)
    throw Object.assign(new Error(`VISION_UPSTREAM_${response.status}`), {
      statusCode: billingStop ? 503 : 502,
      code: billingStop ? 'VISION_QUOTA_STOPPED' : 'VISION_UNAVAILABLE',
      tripBreaker: billingStop,
    })
  }
  const payload = JSON.parse(rawText) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }
  const respParts = payload?.candidates?.[0]?.content?.parts || []
  return respParts.map(p => (typeof p?.text === 'string' ? p.text : '')).join('')
}

export function registerVision(
  api: FastifyInstance,
  authorize: (r: FastifyRequest) => Promise<boolean>,
  db?: VisionQueryable,
  dailyQuotaOverride?: number,
) {
  let processing = 0
  let quotaBreakerTripped = false

  api.get('/vision/status', async (request, reply) => {
    if (!await authorize(request)) return reply.code(401).send({ code: 'AUTH_REQUIRED', message: '请重新登录' })
    const config = readVisionConfig()
    const dailyQuota = dailyQuotaOverride !== undefined ? dailyQuotaOverride : (config ? config.dailyQuota : readVisionDailyQuota())
    const userId = (request.user as { sub?: string } | undefined)?.sub
    let usedToday = 0
    if (db && userId && dailyQuota > 0) {
      try {
        usedToday = await getVisionDailyUsed(db, userId)
      } catch {
        request.log.warn('Failed to query vision daily usage')
      }
    }
    return {
      enabled: Boolean(config) && !quotaBreakerTripped,
      provider: config ? config.provider : null,
      model: config ? config.model : null,
      breakerTripped: quotaBreakerTripped,
      dailyQuota,
      usedToday,
      remainingToday: dailyQuota > 0 ? Math.max(0, dailyQuota - usedToday) : null,
    }
  })

  api.post<{ Body: { image?: unknown; dateImage?: unknown; mode?: unknown } }>('/vision/recognize', {
    bodyLimit: 10 * 1024 * 1024,
  }, async (request, reply) => {
    if (!await authorize(request)) return reply.code(401).send({ code: 'AUTH_REQUIRED', message: '请重新登录' })
    const config = readVisionConfig()
    if (!config) {
      return reply.code(503).send({
        code: 'VISION_NOT_CONFIGURED',
        message: '拍照识别服务暂未接入密钥，请手动填写',
      })
    }
    if (quotaBreakerTripped) {
      return reply.code(503).send({
        code: 'VISION_QUOTA_STOPPED',
        message: '识图免费额度已暂停或用尽，请手动填写',
      })
    }
    if (processing >= 2) {
      return reply.code(429).send({ code: 'BUSY', message: '识别请求较多，请稍后再试' })
    }

    const dailyQuota = dailyQuotaOverride !== undefined ? dailyQuotaOverride : config.dailyQuota
    const userId = (request.user as { sub?: string } | undefined)?.sub
    const usageDay = getShanghaiDateString()
    let quotaConsumed = false
    let quotaSnapshot: { dailyQuota: number; usedToday: number; remainingToday: number | null } = {
      dailyQuota,
      usedToday: 0,
      remainingToday: dailyQuota > 0 ? dailyQuota : null,
    }

    processing++
    try {
      const mainJpeg = await normalizeBase64Image(request.body?.image, 1024, 80)
      const hasDateImg = typeof request.body?.dateImage === 'string' && request.body.dateImage.length > 0
      const dateJpeg = hasDateImg ? await normalizeBase64Image(request.body?.dateImage, 1600, 88) : undefined
      const requestedMode = request.body?.mode === 'ocr_fusion' ? 'ocr_fusion' : (hasDateImg ? 'ocr_fusion' : 'fast')

      if (db && userId && dailyQuota > 0) {
        const result = await consumeVisionDailyQuota(db, userId, dailyQuota, usageDay)
        if (!result.allowed) {
          return reply.code(429).send({
            code: 'VISION_DAILY_QUOTA_EXCEEDED',
            message: '今日免费识图次数已用完，请明日再试或手动录入',
            dailyQuota,
            usedToday: result.usedToday,
            remainingToday: 0,
          })
        }
        quotaConsumed = true
        quotaSnapshot = {
          dailyQuota,
          usedToday: result.usedToday,
          remainingToday: result.remainingToday,
        }
      }

      let rawText = ''
      let modeUsed: 'A_fast' | 'C_ocr_fusion' = 'A_fast'

      if (config.provider === 'gemini') {
        rawText = await callGeminiNative(config, mainJpeg, dateJpeg)
      } else if (requestedMode === 'ocr_fusion' && config.allowedModels.includes(config.ocrModel)) {
        // 模式 C：先用 qwen-vl-ocr 提取并清洗坐标前缀，再融合进 qwen3.8-flash
        modeUsed = 'C_ocr_fusion'
        const ocrParts: unknown[] = [
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${dateJpeg || mainJpeg}` }, min_pixels: 32 * 32 * 4, max_pixels: 32 * 32 * 2048 },
          { type: 'text', text: OCR_PROMPT },
        ]
        const ocrRaw = await callOpenAiCompatible(config, config.ocrModel, ocrParts, false)
        const cleanOcr = stripOcrCoordinates(ocrRaw)
        const fusionPrompt = cleanOcr
          ? `${VISION_PROMPT}\n\n【专业 OCR 提取的包装印刷文字，请交叉核对日期/规格/条码】：\n${cleanOcr}`
          : VISION_PROMPT
        const visionParts: unknown[] = [
          { type: 'text', text: fusionPrompt },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${mainJpeg}` } },
        ]
        if (dateJpeg) visionParts.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${dateJpeg}` } })
        rawText = await callOpenAiCompatible(config, config.model, visionParts, true)
      } else {
        // 默认模式 A：单次 qwen3.8-flash（关闭思考模式，约 3.5s）
        const visionParts: unknown[] = [
          { type: 'text', text: VISION_PROMPT },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${mainJpeg}` } },
        ]
        rawText = await callOpenAiCompatible(config, config.model, visionParts, true)
      }

      const parsed = extractJsonObject(rawText)
      if (!parsed) {
        if (quotaConsumed && db && userId) {
          await refundVisionDailyQuota(db, userId, usageDay).catch(() => {})
        }
        return reply.code(502).send({ code: 'VISION_PARSE_FAILED', message: '识别结果无法解析，请手动填写' })
      }
      return { ok: true, modeUsed, data: sanitizeRecognized(parsed), quota: quotaSnapshot }
    } catch (err) {
      if (quotaConsumed && db && userId) {
        await refundVisionDailyQuota(db, userId, usageDay).catch(() => {})
      }
      const e = err as { statusCode?: number; code?: string; message?: string; name?: string; tripBreaker?: boolean }
      if (e?.tripBreaker) {
        quotaBreakerTripped = true
        request.log.warn({ provider: config.provider, code: e.code }, 'Vision quota circuit breaker tripped')
        return reply.code(503).send({
          code: 'VISION_QUOTA_STOPPED',
          message: '识图免费额度已暂停或用尽，请手动填写',
        })
      }
      if (e?.statusCode === 400 || e?.statusCode === 422 || e?.statusCode === 403) {
        return reply.code(e.statusCode).send({ code: e.code || 'INVALID_REQUEST', message: e.message || '图片格式不支持' })
      }
      const isTimeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
      request.log.warn({ provider: config.provider, isTimeout }, 'Vision recognition failed')
      return reply.code(isTimeout ? 504 : 502).send({
        code: isTimeout ? 'VISION_TIMEOUT' : 'VISION_UNAVAILABLE',
        message: isTimeout ? '识别超时，请手动填写' : '识别服务暂时不可用，请手动填写',
      })
    } finally {
      processing--
    }
  })
}
