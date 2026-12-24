// 长辈关怀模式（P0）：微信关怀模式 / 系统大字体自动感知、本地持久化与安全触觉反馈。
const CARE_MODE_STORAGE_KEY = 'mi_large_text_v1'
const CARE_MODE_AUTO_FLAG_KEY = 'mi_care_mode_auto_v1'
const CARE_MODES = ['system', 'on', 'off']
const CARE_MODE_LABELS = { system: '跟随系统', on: '始终开启', off: '始终关闭' }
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

function readMode() {
  const stored = safeGetStorage(CARE_MODE_STORAGE_KEY)
  if (stored === 'large' && safeGetStorage(CARE_MODE_AUTO_FLAG_KEY) !== '1') return 'on'
  if (stored === 'standard') return 'off'
  return 'system'
}

function resolveCareMode(mode, fontSize) {
  const normalized = CARE_MODES.indexOf(mode) >= 0 ? mode : 'system'
  if (normalized === 'on') return { mode: 'on', enabled: true, autoDetected: false }
  if (normalized === 'off') return { mode: 'off', enabled: false, autoDetected: false }
  const size = fontSize === undefined ? readSystemFontSize() : fontSize
  const auto = size !== null && Number.isFinite(size) && size >= AUTO_DETECT_FONT_THRESHOLD
  return { mode: 'system', enabled: auto, autoDetected: auto }
}

function readStoredCareMode() {
  return safeGetStorage(CARE_MODE_STORAGE_KEY) === 'large'
}

// 兼容旧存储值（'large'/'standard'），三态为 system（跟随系统）/ on（始终开启）/ off（始终关闭）。
function resolveInitialCareMode() {
  const mode = readMode()
  if (mode === 'on') return { mode: 'on', enabled: true, autoDetected: false }
  if (mode === 'off') return { mode: 'off', enabled: false, autoDetected: false }
  const fontSize = readSystemFontSize()
  if (fontSize !== null && fontSize >= AUTO_DETECT_FONT_THRESHOLD) {
    safeSetStorage(CARE_MODE_STORAGE_KEY, 'large')
    safeSetStorage(CARE_MODE_AUTO_FLAG_KEY, '1')
    return { mode: 'system', enabled: true, autoDetected: true }
  }
  return { mode: 'system', enabled: false, autoDetected: false }
}

function writeMode(mode) {
  const normalized = CARE_MODES.indexOf(mode) >= 0 ? mode : 'system'
  if (normalized === 'on') {
    safeSetStorage(CARE_MODE_STORAGE_KEY, 'large')
    safeSetStorage(CARE_MODE_AUTO_FLAG_KEY, '0')
    return resolveCareMode('on')
  }
  if (normalized === 'off') {
    safeSetStorage(CARE_MODE_STORAGE_KEY, 'standard')
    safeSetStorage(CARE_MODE_AUTO_FLAG_KEY, '0')
    return resolveCareMode('off')
  }
  const fontSize = readSystemFontSize()
  const auto = fontSize !== null && fontSize >= AUTO_DETECT_FONT_THRESHOLD
  safeSetStorage(CARE_MODE_STORAGE_KEY, auto ? 'large' : '')
  safeSetStorage(CARE_MODE_AUTO_FLAG_KEY, auto ? '1' : '0')
  return { mode: 'system', enabled: auto, autoDetected: auto }
}

function writeManualCareMode(enabled) {
  return writeMode(enabled ? 'on' : 'off').enabled
}

function triggerCareHaptic(enabled, type) {
  if (!enabled) return
  try {
    // 开发者工具模拟器无物理马达，会用“整个屏幕抖动”模拟震动；仅在真机触发触觉反馈。
    if (typeof wx !== 'undefined' && typeof wx.getDeviceInfo === 'function') {
      const info = wx.getDeviceInfo()
      if (info && info.platform === 'devtools') return
    }
    if (typeof wx !== 'undefined' && typeof wx.vibrateShort === 'function') {
      wx.vibrateShort({ type: type || 'medium', fail() {} })
    }
  } catch (_) {}
}

module.exports = {
  CARE_MODE_STORAGE_KEY,
  CARE_MODE_AUTO_FLAG_KEY,
  CARE_MODES,
  CARE_MODE_LABELS,
  AUTO_DETECT_FONT_THRESHOLD,
  readSystemFontSize,
  readMode,
  writeMode,
  resolveCareMode,
  readStoredCareMode,
  resolveInitialCareMode,
  writeManualCareMode,
  triggerCareHaptic,
}
