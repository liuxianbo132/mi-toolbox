const isolatedAppId = 'wx4703afcc8d89627f'
const { getFamilyTrialConfig } = require('./family-trial-config')

function backendEnvironment(wx, legacyRollback = false) {
  const family = getFamilyTrialConfig()
  const account = typeof wx.getAccountInfoSync === 'function' && wx.getAccountInfoSync()
  const miniProgram = account && account.miniProgram
  const device = typeof wx.getDeviceInfo === 'function' && wx.getDeviceInfo()

  // 显式启用的家庭构建：配置无效 → FAMILY_CONFIG_INVALID；AppID 不同或缺信息 → FAMILY_ENV_UNRECOGNIZED；
  // 两种拒绝都不回退既有路径（拒绝态零网络请求、零旧会话，见 family-auth 拒绝分支）。
  // 支持环境：trial/release 仅 HTTPS；develop 需 devtools（HTTP 仅限配置已校验的环回 origin）。
  // 未配置家庭环境时拒绝联网。只有回退构建显式指定 legacyRollback 才连接旧云。
  if (family.enabled) {
    if (family.invalid) return { provider: 'family', baseUrl: '', rejected: 'FAMILY_CONFIG_INVALID' }
    if (!miniProgram || miniProgram.appId !== family.appId) {
      return { provider: 'family', baseUrl: '', rejected: 'FAMILY_ENV_UNRECOGNIZED' }
    }
    const isRelease = miniProgram.envVersion === 'release'
    const isTrial = miniProgram.envVersion === 'trial'
    const isDevelop = miniProgram.envVersion === 'develop'
    const httpsBase = family.apiBaseUrl.startsWith('https://')
    if ((isTrial || isRelease) && !httpsBase) return { provider: 'family', baseUrl: '', rejected: 'FAMILY_ENV_UNRECOGNIZED' }
    if (isDevelop && !(device && device.platform === 'devtools')) {
      return { provider: 'family', baseUrl: '', rejected: 'FAMILY_ENV_UNRECOGNIZED' }
    }
    if (!isTrial && !isDevelop && !isRelease) return { provider: 'family', baseUrl: '', rejected: 'FAMILY_ENV_UNRECOGNIZED' }
    return {
      provider: 'family',
      baseUrl: family.apiBaseUrl,
      family: true,
      binding: { appId: family.appId, origin: family.apiBaseUrl },
    }
  }

  if (!miniProgram || miniProgram.appId !== isolatedAppId) {
    if (legacyRollback === true && miniProgram) return { provider: 'workbuddy' }
    return { provider: 'family', baseUrl: '', rejected: 'FAMILY_CONFIG_INVALID' }
  }
  const canUseLocal = miniProgram.envVersion === 'develop' && device && device.platform === 'devtools'
  return { provider: 'local', baseUrl: canUseLocal ? 'http://127.0.0.1:3000' : '' }
}

module.exports = { backendEnvironment }
