const STORAGE_PREFIX = 'mi_item_entry_options_v1:'
const MAX_HISTORY = 8

const QUANTITY_PRESETS = ['1', '2', '3', '5', '10']
const UNIT_PRESETS = ['个', '盒', '瓶', '袋', '包', '支', '箱']
const SPEC_PRESETS = {
  food: ['100 g', '250 g', '500 g', '1 kg', '250 mL', '500 mL'],
  medicine: ['10 片', '20 片', '30 片', '10 粒', '20 粒', '10 mL'],
  daily: ['100 g', '500 g', '500 mL', '1 L', '100 抽', '3 卷'],
  other: ['1 件', '1 套', '标准装', '小号', '大号'],
}

function storageKey(userId) {
  return typeof userId === 'string' && userId ? STORAGE_PREFIX + userId : ''
}

function readHistory(key) {
  if (!key) return {}
  try {
    const history = wx.getStorageSync(key)
    return history && typeof history === 'object' && !Array.isArray(history) ? history : {}
  } catch (_) {
    return {}
  }
}

function sanitize(value, quantity) {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const text = String(value).trim()
  if (!text || text.length > 40) return ''
  return !quantity || (Number.isFinite(Number(text)) && Number(text) > 0) ? text : ''
}

function recent(values, quantity) {
  if (!Array.isArray(values)) return []
  return [...new Set(values.map((value) => sanitize(value, quantity)).filter(Boolean))].slice(0, MAX_HISTORY)
}

function getEntryOptions(userId, category) {
  const history = readHistory(storageKey(userId))
  const categorized = Object.hasOwn(SPEC_PRESETS, category)
  return {
    quantity: [...new Set([...recent(history.quantity, true), ...QUANTITY_PRESETS])],
    unit: [...new Set([...recent(history.unit), ...UNIT_PRESETS])],
    spec: categorized ? [...new Set([...recent(history['spec:' + category]), ...SPEC_PRESETS[category]])] : [],
  }
}

function rememberEntryOptions(userId, category, { quantity, unit, spec }) {
  const key = storageKey(userId)
  if (!key) return
  const history = readHistory(key)
  const savedQuantity = sanitize(quantity, true)
  const savedUnit = sanitize(unit)
  const savedSpec = sanitize(spec)
  if (savedQuantity) history.quantity = recent([savedQuantity, ...recent(history.quantity, true)], true)
  if (savedUnit) history.unit = recent([savedUnit, ...recent(history.unit)])
  if (savedSpec && Object.hasOwn(SPEC_PRESETS, category)) {
    const field = 'spec:' + category
    history[field] = recent([savedSpec, ...recent(history[field])])
  }
  try { wx.setStorageSync(key, history) } catch (_) { /* Local suggestions must not block a saved item. */ }
}

module.exports = { getEntryOptions, rememberEntryOptions }
