// 后端日期校验与到期日计算（严格沿用 utils/date.js 生产当天计第 1 天口径）

export function isValidIsoDate(value, { allowFuture = true } = {}) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  if (y < 1990 || y > 2100) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return false
  if (!allowFuture) {
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    if (value > today) return false
  }
  return true
}

// 解析中文/数字保质期表达，返回天数（例如 "180天" -> 180, "12个月" -> 360, "2年" -> 730）
export function parseShelfLifeToDays(rawText, numericDays) {
  if (Number.isInteger(numericDays) && numericDays >= 1 && numericDays <= 3650) {
    return numericDays
  }
  if (typeof rawText !== 'string' || !rawText.trim()) return null
  const s = rawText.trim()
  const dayMatch = /(\d{1,4})\s*(?:天|日)/.exec(s)
  if (dayMatch) {
    const days = Number(dayMatch[1])
    return days >= 1 && days <= 3650 ? days : null
  }
  const monthMatch = /(\d{1,3})\s*个?月/.exec(s)
  if (monthMatch) {
    const days = Number(monthMatch[1]) * 30
    return days >= 1 && days <= 3650 ? days : null
  }
  const yearMatch = /(\d{1,2})\s*年/.exec(s)
  if (yearMatch) {
    const days = Number(yearMatch[1]) * 365
    return days >= 1 && days <= 3650 ? days : null
  }
  return null
}

// 生产日期 + 保质期天数 -> 到期日期（生产当天计第 1 天，与小程序 utils/date.js 完全一致）
export function calcExpiryDate(productionDateStr, shelfLifeDays) {
  if (!isValidIsoDate(productionDateStr, { allowFuture: false })) return null
  const days = Number(shelfLifeDays)
  if (!Number.isInteger(days) || days < 1 || days > 3650) return null
  const [y, m, d] = productionDateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + days - 1)
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

// 后端统一收口到期日：若模型未直接读出有效 expiryDate，但有 productionDate + shelfLife，则由后端计算
export function reconcileDates(fields) {
  const productionDate = isValidIsoDate(fields.productionDate, { allowFuture: false })
    ? fields.productionDate
    : null
  const directExpiry = isValidIsoDate(fields.expiryDate, { allowFuture: true })
    ? fields.expiryDate
    : null
  const shelfLifeDays = parseShelfLifeToDays(fields.shelfLife, fields.shelfLifeDays)

  if (directExpiry) {
    return {
      productionDate,
      shelfLifeDays,
      expiryDate: directExpiry,
      expiryDateSource: 'model_direct',
    }
  }
  if (productionDate && shelfLifeDays) {
    const computed = calcExpiryDate(productionDate, shelfLifeDays)
    if (computed) {
      return {
        productionDate,
        shelfLifeDays,
        expiryDate: computed,
        expiryDateSource: 'calculated_by_backend',
      }
    }
  }
  return {
    productionDate,
    shelfLifeDays,
    expiryDate: null,
    expiryDateSource: null,
  }
}
