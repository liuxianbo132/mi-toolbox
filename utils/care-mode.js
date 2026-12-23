// 长辈关怀模式（P0）：微信关怀模式 / 系统大字体自动感知、本地持久化与安全触觉反馈。
const CARE_MODE_STORAGE_KEY = 'mi_large_text_v1'
const CARE_MODE_AUTO_FLAG_KEY = 'mi_care_mode_auto_v1'
const AUTO_DETECT_FONT_THRESHOLD = 20

function safeGetStorage(key) {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      return wx.getStorageSync(key)
    }
  } catch (_) {}
  return ''
}

function safeSetStorage(key, value) {
  try {
    if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(key, value)
    }
  } catch (_) {}
}

function readSystemFontSize() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getAppBaseInfo === 'function') {
      const info = wx.getAppBaseInfo()
      const size = info && Number(info.fontSizeSetting)
      return Number.isFinite(size) ? size : null
    }
  } catch (_) {}
  return null
}

function readStoredCareMode() {
  return safeGetStorage(CARE_MODE_STORAGE_KEY) === 'large'
}

// 若用户从未手动设置过 mi_large_text_v1，且系统/微信字号 >= 20，自动启用并记录自动开启标志；
// 若用户曾手动开启或关闭（'large' / 'standard'），严格尊重用户选择，不反复覆盖。
function resolveInitialCareMode() {
  const stored = safeGetStorage(CARE_MODE_STORAGE_KEY)
  if (stored === 'large') {
    return { enabled: true, autoDetected: safeGetStorage(CARE_MODE_AUTO_FLAG_KEY) === '1' }
  }
  if (stored === 'standard') {
    return { enabled: false, autoDetected: false }
  }
  const fontSize = readSystemFontSize()
  if (fontSize !== null && fontSize >= AUTO_DETECT_FONT_THRESHOLD) {
    safeSetStorage(CARE_MODE_STORAGE_KEY, 'large')
    safeSetStorage(CARE_MODE_AUTO_FLAG_KEY, '1')
    return { enabled: true, autoDetected: true }
  }
  return { enabled: false, autoDetected: false }
}

function writeManualCareMode(enabled) {
  safeSetStorage(CARE_MODE_STORAGE_KEY, enabled ? 'large' : 'standard')
  safeSetStorage(CARE_MODE_AUTO_FLAG_KEY, '0')
  return !!enabled
}

function triggerCareHaptic(enabled, type) {
  if (!enabled) return
  try {
    if (typeof wx !== 'undefined' && typeof wx.vibrateShort === 'function') {
      wx.vibrateShort({ type: type || 'medium', fail() {} })
    }
  } catch (_) {}
}

module.exports = {
  CARE_MODE_STORAGE_KEY,
  CARE_MODE_AUTO_FLAG_KEY,
  AUTO_DETECT_FONT_THRESHOLD,
  readSystemFontSize,
  readStoredCareMode,
  resolveInitialCareMode,
  writeManualCareMode,
  triggerCareHaptic,
}
