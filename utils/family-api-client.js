// 家庭试用版客户端：仅微信登录（无开发登录入口），其余数据通道复用本地适配器实现。
// environment.rejected 存在（配置无效/环境未识别）时会话进入拒绝态：零网络请求、零旧会话。
const { createFamilyAuth } = require('./family-auth')
const { createLocalClient } = require('./local-api-client')

function createFamilyClient(wx, environment) {
  const binding = environment.binding || null
  const client = createLocalClient(wx, environment.baseUrl, (w, request) => {
    const auth = createFamilyAuth(w, request, binding)
    return { ...auth, getSession: () => auth.getSession(), signInWithWechat: code => auth.signInWithWechat(code) }
  })
  return {
    ...client,
    llm: { chat: { completions: {
      create() { throw new Error('请使用服务端识图接口 /vision/recognize') },
    } } },
  }
}

module.exports = { createFamilyClient }
