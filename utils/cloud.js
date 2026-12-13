const { backendEnvironment } = require('./backend-environment')

// publicConfig 由 workbuddy_cloud_service activate 返回，来源唯一
// 契约 v1.6「环境身份」：生产应用 wbapp_r53cbHLLmYxU6r3LT4wbA6（旧应用 wbapp_mCzPMhf3up1PsJr96aYq59 冻结为存档，勿引用）
const publicConfig = {
  endpoint: 'https://mp-api.app.workbuddy.host',
  publishableKey: 'wbpk_r53cbHLLmYxU6r3LT4wbA6_ZmdYunWudLYuvgPHMMQwiYaDMHmFHWGW',
  workBuddyOAuthClientId: 'cb_jq6QyEPkOkJXPcpz0JxS_wbapp_r53cbHLLmYxU6r3LT4wbA6',
}

function createWorkBuddyClient() {
  const { createMiniProgramWorkBuddyCloud } = require('@tencent-ai/workbuddy-cloud-sdk/miniprogram')
  const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics')
  return createMiniProgramWorkBuddyCloud({ ...publicConfig, wx: createDiagnosticWx(wx) })
}

const environment = backendEnvironment(wx)
const cloud = environment.provider === 'family'
  ? require('./family-api-client').createFamilyClient(wx, environment)
  : environment.provider === 'local'
    ? require('./local-api-client').createLocalClient(wx, environment.baseUrl)
    : createWorkBuddyClient()

module.exports = { cloud, publicConfig }
