// 拍照识别（视觉录入）：chooseMedia → base64 → 服务端 /vision/recognize（或旧云开发 LLM）→ 结构化字段
// 失败契约：任何异常返回 { error: '提示文案', code?: string }，表单保留手动输入，不阻断主流程
const { cloud } = require('./cloud')

const VISION_MODEL = 'glm-5.3-flash'

const PROMPT = [
  '你是家庭物品识别助手。识别图片中的商品或物品，只输出一个 JSON 对象（不要 markdown 代码块、不要任何多余文字）：',
  '{"name":"物品名称（简短，品牌+品类即可，如 蒙牛纯牛奶）","category":"food|medicine|daily|other 四选一","brand":"品牌或null","spec":"规格或null","unit":"常见单位或null","expiryDate":"YYYY-MM-DD 或 null","shelfLifeDays":整数或null,"productionDate":"YYYY-MM-DD 或 null"}',
  'category 判断：食品饮料=food；药品/保健品=medicine；洗护清洁纸品等日用品=daily；无法归类=other。',
  'shelfLifeDays：包装印「保质期 X 天」填 X；印「X 个月」换算为 30×X；印「保质期至 YYYY-MM-DD」且能看到生产日期则换算天数；无法判断填 null。',
  'productionDate：包装上的生产日期；看不到就填 null。',
].join('\n')

function chooseImage(sourceType) {
  return new Promise(function (resolve) {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: Array.isArray(sourceType) && sourceType.length ? sourceType : ['camera', 'album'],
      sizeType: ['compressed'],
      success: function (res) {
        const f = res && res.tempFiles && res.tempFiles[0]
        resolve(f ? f.tempFilePath : '')
      },
      fail: function () {
        resolve('') // 取消/无权限：按取消处理，不提示
      },
    })
  })
}

function readBase64(filePath) {
  return new Promise(function (resolve) {
    wx.getFileSystemManager().readFile({
      filePath: filePath,
      encoding: 'base64',
      success: function (res) {
        resolve(res.data || '')
      },
      fail: function () {
        resolve('')
      },
    })
  })
}

// 旧云开发流式接口兜底；手动迭代 AsyncIterable（兼容小程序编译）
async function chatVision(base64) {
  const stream = cloud.llm.chat.completions.create({
    model: VISION_MODEL,
    stream: true,
    temperature: 0.1,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: PROMPT },
          { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + base64 } },
        ],
      },
    ],
  })
  let text = ''
  const iter = typeof stream[Symbol.asyncIterator] === 'function' ? stream[Symbol.asyncIterator]() : stream
  let step = await iter.next()
  while (!step.done) {
    const chunk = step.value
    const choice = chunk && chunk.choices && chunk.choices[0]
    const delta = choice && choice.delta
    if (delta && delta.content) text += delta.content
    step = await iter.next()
  }
  return text
}

function extractJSON(text) {
  if (!text) return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch (e) {
    return null
  }
}

function isValidIsoDate(value, allowFuture) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parts = value.split('-').map(Number)
  const year = parts[0]
  const month = parts[1]
  const day = parts[2]
  if (year < 1900 || year > 2100) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false
  if (!allowFuture) {
    const now = new Date()
    const today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-')
    return value <= today
  }
  return true
}

function cleanText(value, maxLen) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().slice(0, maxLen)
  return trimmed || null
}

// 模型输出不可信：逐字段白名单/类型/范围校验，非法一律置 null（由用户手动填写）
function sanitize(data) {
  const out = {
    name: null,
    category: null,
    brand: null,
    spec: null,
    unit: null,
    quantity: null,
    barcode: null,
    expiryDate: null,
    shelfLifeDays: null,
    productionDate: null,
    noExpiry: false,
  }
  if (!data || typeof data !== 'object') return out
  out.name = cleanText(data.name, 40)
  out.brand = cleanText(data.brand, 30)
  out.spec = cleanText(data.spec, 30)
  out.unit = cleanText(data.unit, 12)
  if (typeof data.barcode === 'string' || typeof data.barcode === 'number') {
    const digits = String(data.barcode).replace(/[^\d]/g, '')
    if (digits.length >= 8 && digits.length <= 14) out.barcode = digits
  }
  if (data.quantity !== null && data.quantity !== undefined && data.quantity !== '') {
    const q = Number(data.quantity)
    if (isFinite(q) && q > 0 && q <= 9999) out.quantity = q
  }
  const CATS = ['food', 'medicine', 'daily', 'other']
  if (typeof data.category === 'string' && CATS.indexOf(data.category) >= 0) out.category = data.category
  if (isValidIsoDate(data.expiryDate, true)) out.expiryDate = data.expiryDate
  const rawDays = data.shelfLifeDays
  if (typeof rawDays === 'number' || (typeof rawDays === 'string' && /^\d+$/.test(rawDays.trim()))) {
    const days = Number(rawDays)
    if (isFinite(days) && Math.floor(days) === days && days >= 1 && days <= 3650) {
      out.shelfLifeDays = days
    }
  }
  if (isValidIsoDate(data.productionDate, false)) {
    out.productionDate = data.productionDate
  }
  out.noExpiry = data.noExpiry === true && !out.expiryDate && !out.productionDate && !out.shelfLifeDays
    && out.category !== 'food' && out.category !== 'medicine'
  return out
}

// 流式请求不设超时会一直挂着 loading；30 秒兜底
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise(function (resolve, reject) {
      setTimeout(function () {
        reject(new Error('识别超时'))
      }, ms)
    }),
  ])
}

async function recognizeBase64(base64) {
  if (!base64) return { error: '图片读取失败，请手动填写' }
  if (base64.length > 5600000) return { error: '图片过大，请重新拍摄' }

  // 优先走自建后端 /vision/recognize 双协议代理
  if (cloud && cloud.vision && typeof cloud.vision.recognize === 'function') {
    const res = await withTimeout(cloud.vision.recognize(base64), 30000)
    if (res && res.error) {
      return {
        error: res.error.message || '识别失败，请手动填写',
        code: res.error.code || 'VISION_ERROR',
      }
    }
    const payload = res && res.data && res.data.data ? res.data.data : (res && res.data)
    return { data: sanitize(payload) }
  }

  // 兼容旧 WorkBuddy 云开发 LLM 通道
  const text = await withTimeout(chatVision(base64), 30000)
  const obj = extractJSON(text)
  if (!obj) return { error: '识别结果无法解析，请手动填写' }
  return { data: sanitize(obj) }
}

async function recognizeImagePath(filePath) {
  if (!filePath) return { error: '' }
  try {
    const base64 = await readBase64(filePath)
    return await recognizeBase64(base64)
  } catch (e) {
    console.warn('[vision] recognize failed:', e)
    if (e && e.message === '识别超时') return { error: '识别超时，请手动填写' }
    return { error: '识别失败，请手动填写' }
  }
}

// 返回 { data: {name, category, brand, spec, unit, expiryDate, shelfLifeDays, productionDate} } | { error: '文案' } | { error: '' }（用户取消）
async function recognizeFromImage(options) {
  try {
    const sourceType = options && options.sourceType
    const path = await chooseImage(sourceType)
    if (!path) return { error: '' }
    return await recognizeImagePath(path)
  } catch (e) {
    console.warn('[vision] recognize failed:', e)
    if (e && e.message === '识别超时') return { error: '识别超时，请手动填写' }
    return { error: '识别失败，请手动填写' }
  }
}

module.exports = { recognizeFromImage, recognizeImagePath, sanitize, VISION_MODEL }
