const isolatedAppId = 'wx4703afcc8d89627f'

function backendEnvironment(wx) {
  const account = typeof wx.getAccountInfoSync === 'function' && wx.getAccountInfoSync()
  const miniProgram = account && account.miniProgram
  if (!miniProgram || miniProgram.appId !== isolatedAppId) return { provider: 'workbuddy' }

  const device = typeof wx.getDeviceInfo === 'function' && wx.getDeviceInfo()
  const canUseLocal = miniProgram.envVersion === 'develop' && device && device.platform === 'devtools'
  return { provider: 'local', baseUrl: canUseLocal ? 'http://127.0.0.1:3000' : '' }
}

module.exports = { backendEnvironment }
