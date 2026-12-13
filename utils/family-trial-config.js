// 家庭试用构建配置：默认关闭。
// enabled=true 属发布配置变更：必须同时写明批准的 AppID 与 API origin，缺一按配置缺失拒绝。
// 本文件只由发布流程显式修改；运行时没有任何开关、环境变量或测试注入点。
// STAGING 测试夹具标记与模拟上游不得进入本文件或发布路径。
const config = {
  enabled: false,
  appId: '',
  apiBaseUrl: '',
}

// 只接受完整 origin：禁止凭据、路径、查询、片段；https 仅默认端口或显式 443；
// http 仅限环回地址且必须带 1024-49151 的非常规端口（供开发核对，trial 不允许 http）。
function normalizeOrigin(rawUrl) {
  // Mini program JSCore does not guarantee the browser URL constructor.
  if (typeof rawUrl !== 'string' || /\s/.test(rawUrl)) return null
  const https = /^https:\/\/([a-z0-9.-]{1,253})(?::443)?\/?$/i.exec(rawUrl)
  if (https) {
    const host = https[1].toLowerCase()
    const labels = host.split('.')
    if (!/^[a-z]{2,63}$/.test(labels[labels.length - 1]) || labels.length < 2 ||
        !labels.every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))) return null
    return 'https://' + host
  }
  const local = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{3,4})\/?$/.exec(rawUrl)
  return local && +local[2] >= 1024 && +local[2] <= 49151 ? 'http://' + local[1] + ':' + local[2] : null
}

function validateFamilyConfig(source) {
  if (!source || !source.enabled) return { enabled: false }
  const origin = normalizeOrigin(source.apiBaseUrl)
  const appIdOk = /^wx[0-9a-f]{16}$/.test(source.appId || '')
  if (!appIdOk || !origin) return { enabled: true, invalid: true }
  return { enabled: true, appId: source.appId, apiBaseUrl: origin }
}

function getFamilyTrialConfig() {
  return validateFamilyConfig(config)
}

module.exports = { getFamilyTrialConfig, validateFamilyConfig }
