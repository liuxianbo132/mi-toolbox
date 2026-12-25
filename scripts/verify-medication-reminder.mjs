import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const serverRequire = createRequire(resolve('server/package.json'))
const Fastify = serverRequire('fastify')

async function main() {
  // 1. 静态核对 SQL 21 与 migrations.json 登记一致性
  const manifest = JSON.parse(readFileSync(resolve('sql/migrations.json'), 'utf8'))
  assert.ok(manifest.late.includes('21-medication-reminders'), '21-medication-reminders 必须登记在 migrations.json.late')
  assert.ok(manifest.drift['21-medication-reminders'], '21-medication-reminders 必须登记 drift 探针')
  const sql21 = readFileSync(resolve('sql/21-medication-reminders.sql'), 'utf8')
  assert.match(sql21, /REVOKE ALL ON TABLE mi_local\.wechat_push_channels FROM PUBLIC, anon, authenticated/)
  assert.match(sql21, /find_due_medication_reminders/)
  assert.match(sql21, /'patient_admin'/)

  // 2. 导入编译后的服务端模块
  const mod = await import('../server/dist/medication-reminder.js')
  const {
    readMedicationReminderConfig,
    encryptOpenId,
    decryptOpenId,
    truncateWechatThing,
    formatWechatTime,
    buildSubscribePayload,
    buildWebhookPayload,
    buildWecomAppPayload,
    createMedicationReminderService,
    registerMedicationReminders,
  } = mod

  // 2a. 配置开关、默认 leadMinutes=0（不早发）与安全边界
  const offCfg = readMedicationReminderConfig({})
  assert.equal(offCfg.enabled, false)
  assert.equal(offCfg.configured, false)
  assert.equal(offCfg.leadMinutes, 0)
  assert.throws(() => readMedicationReminderConfig({ MI_MED_REMINDER_ENABLED: '1' }), /MI_MED_REMINDER_OPENID_KEY/)

  const keyHex = randomBytes(32).toString('hex')
  assert.throws(() => readMedicationReminderConfig({
    NODE_ENV: 'production',
    MI_MED_REMINDER_ENABLED: '1',
    MI_MED_REMINDER_OPENID_KEY: keyHex,
    MI_MED_REMINDER_API_BASE: 'http://127.0.0.1:3010',
  }), /MI_MED_REMINDER_API_BASE/)

  const enabledNoTemplate = readMedicationReminderConfig({
    MI_MED_REMINDER_ENABLED: '1',
    MI_MED_REMINDER_OPENID_KEY: keyHex,
    MI_WECHAT_APP_ID: 'wx1234567890abcdef',
    MI_WECHAT_APP_SECRET: '0123456789abcdef0123456789abcdef',
  })
  assert.equal(enabledNoTemplate.enabled, true)
  assert.equal(enabledNoTemplate.configured, false)

  const cfg = readMedicationReminderConfig({
    MI_MED_REMINDER_ENABLED: '1',
    MI_MED_REMINDER_OPENID_KEY: keyHex,
    MI_MED_REMINDER_TEMPLATE_ID: 'mT1mT0nRUUCX37-Sl0N1cnlyOimtId7WkmGr1HH_Ltc',
    MI_MED_REMINDER_API_BASE: 'http://127.0.0.1:3010',
    MI_WECHAT_APP_ID: 'wx1234567890abcdef',
    MI_WECHAT_APP_SECRET: '0123456789abcdef0123456789abcdef',
  })
  assert.equal(cfg.configured, true)
  assert.equal(cfg.leadMinutes, 0, '默认不早发（leadMinutes=0）')

  // 2b. AES-256-GCM 加密与 AAD 防跨用户替换
  const enc = encryptOpenId('oX_real_openid_12345', 'user-patient', cfg.openidKey)
  assert.equal(decryptOpenId(enc, 'user-patient', cfg.openidKey), 'oX_real_openid_12345')
  assert.throws(() => decryptOpenId(enc, 'user-other', cfg.openidKey))

  // 2c. 微信字段截断、控制字符清洗、空值回退与跨日时区格式化（模板 4471：thing2/time3/thing5/thing6）
  assert.equal(truncateWechatThing('阿莫西林克拉维酸钾分散片超长药品名称测试超过二十字符', 20).length, 20)
  assert.equal(truncateWechatThing('降压药\u0000\n\t片', 20), '降压药 片')
  assert.equal(truncateWechatThing('   \u0007  ', 20), '用药提醒')
  assert.equal(formatWechatTime('2026-12-16T00:30:00.000Z', 'Asia/Shanghai'), '2026年12月16日 08:30')
  assert.equal(formatWechatTime('2026-12-16T16:05:00.000Z', 'Asia/Shanghai'), '2026年12月17日 00:05', '跨日 UTC 转北京时间')

  const adminPayload = buildSubscribePayload({
    dose_id: 101,
    household_id: 1,
    plan_id: 11,
    scheduled_at: '2026-12-16T00:30:00.000Z',
    item_name: '降压药',
    patient_name: '奶奶',
    recipient_user_id: 'user-admin',
    recipient_role: 'admin',
  }, 'openid-admin', cfg)
  assert.equal(adminPayload.touser, 'openid-admin')
  assert.equal(adminPayload.template_id, 'mT1mT0nRUUCX37-Sl0N1cnlyOimtId7WkmGr1HH_Ltc')
  assert.equal(adminPayload.page, 'pages/medication/medication')
  assert.equal(adminPayload.data.thing2.value, '降压药')
  assert.equal(adminPayload.data.time3.value, '2026年12月16日 08:30')
  assert.match(adminPayload.data.thing5.value, /提醒奶奶/)
  assert.equal(adminPayload.data.thing6.value, '奶奶')

  // 3. 调度验证：本人+管理员双发、无额度跳过、40001 刷新、43101 清零、45009 限流退还、超时退还、并发幂等、脱敏日志
  const channels = new Map([
    ['user-patient', encryptOpenId('openid-patient', 'user-patient', cfg.openidKey)],
    ['user-admin', encryptOpenId('openid-admin', 'user-admin', cfg.openidKey)],
    ['user-no-quota', encryptOpenId('openid-no-quota', 'user-no-quota', cfg.openidKey)],
    ['user-refused', encryptOpenId('openid-refused', 'user-refused', cfg.openidKey)],
    ['user-ratelimit', encryptOpenId('openid-ratelimit', 'user-ratelimit', cfg.openidKey)],
    ['user-flaky', encryptOpenId('openid-flaky', 'user-flaky', cfg.openidKey)],
  ])
  const quotas = new Map([
    ['user-patient', 2],
    ['user-admin', 1],
    ['user-no-quota', 0],
    ['user-refused', 3],
    ['user-ratelimit', 2],
    ['user-flaky', 2],
  ])

  const deliveries = new Map()
  let nextDeliveryId = 1
  const dueRows = [
    {
      dose_id: 201, household_id: 1, plan_id: 10, scheduled_at: '2026-12-16T00:30:00.000Z',
      item_name: '维生素D', patient_name: '小明', recipient_user_id: 'user-patient', recipient_role: 'patient',
    },
    {
      dose_id: 201, household_id: 1, plan_id: 10, scheduled_at: '2026-12-16T00:30:00.000Z',
      item_name: '维生素D', patient_name: '小明', recipient_user_id: 'user-admin', recipient_role: 'admin',
    },
    {
      dose_id: 202, household_id: 1, plan_id: 11, scheduled_at: '2026-12-16T00:30:00.000Z',
      item_name: '钙片', patient_name: '小红', recipient_user_id: 'user-no-quota', recipient_role: 'patient_admin',
    },
    {
      dose_id: 203, household_id: 1, plan_id: 12, scheduled_at: '2026-12-16T00:30:00.000Z',
      item_name: '降压药', patient_name: '爷爷', recipient_user_id: 'user-refused', recipient_role: 'patient',
    },
    {
      dose_id: 204, household_id: 1, plan_id: 13, scheduled_at: '2026-12-16T00:30:00.000Z',
      item_name: '鱼油', patient_name: '爸爸', recipient_user_id: 'user-flaky', recipient_role: 'patient',
    },
    {
      dose_id: 205, household_id: 1, plan_id: 14, scheduled_at: '2026-12-16T00:30:00.000Z',
      item_name: '叶酸', patient_name: '妈妈', recipient_user_id: 'user-no-channel', recipient_role: 'patient',
    },
    {
      dose_id: 206, household_id: 1, plan_id: 15, scheduled_at: '2026-12-16T00:30:00.000Z',
      item_name: '铁剂', patient_name: '姐姐', recipient_user_id: 'user-ratelimit', recipient_role: 'patient',
    },
  ]

  const fakeDb = {
    async query(sql, params = []) {
      if (sql.includes('find_due_medication_reminders')) {
        const pending = dueRows.filter((row) => {
          const existing = deliveries.get(`${row.dose_id}:${row.recipient_user_id}`)
          return !existing || !['sending', 'sent', 'failed'].includes(existing.status)
        })
        return { rows: pending, rowCount: pending.length }
      }
      if (sql.includes('INSERT INTO mi_local.medication_reminder_deliveries')) {
        const [doseId, userId, role, tmpl] = params
        const key = `${doseId}:${userId}`
        const existing = deliveries.get(key)
        if (existing && ['sending', 'sent', 'failed'].includes(existing.status)) {
          return { rows: [], rowCount: 0 }
        }
        const rec = existing || { id: nextDeliveryId++, dose_id: doseId, recipient_user_id: userId }
        rec.recipient_role = role
        rec.template_id = tmpl
        rec.status = 'sending'
        rec.wechat_errcode = null
        deliveries.set(key, rec)
        return { rows: [{ id: rec.id }], rowCount: 1 }
      }
      if (sql.includes('FROM mi_local.wechat_push_channels')) {
        const rec = channels.get(params[0])
        return rec ? { rows: [rec], rowCount: 1 } : { rows: [], rowCount: 0 }
      }
      if (sql.includes('remaining_count = remaining_count - 1')) {
        const cur = quotas.get(params[0]) || 0
        if (cur <= 0) return { rows: [], rowCount: 0 }
        quotas.set(params[0], cur - 1)
        return { rows: [{ remaining_count: cur - 1 }], rowCount: 1 }
      }
      if (sql.includes('SET remaining_count = 0')) {
        quotas.set(params[0], 0)
        return { rows: [], rowCount: 1 }
      }
      if (sql.includes('LEAST(remaining_count + 1')) {
        const cur = quotas.get(params[0]) || 0
        quotas.set(params[0], Math.min(cur + 1, params[2]))
        return { rows: [], rowCount: 1 }
      }
      if (sql.includes('UPDATE mi_local.medication_reminder_deliveries')) {
        const id = params[0]
        for (const rec of deliveries.values()) {
          if (rec.id === id) {
            if (sql.includes("status = 'sent'")) { rec.status = 'sent'; rec.wechat_errcode = 0 }
            else if (sql.includes("status = 'skipped_no_quota'")) rec.status = 'skipped_no_quota'
            else if (sql.includes("status = 'skipped_no_channel'")) rec.status = 'skipped_no_channel'
            else if (sql.includes("status = 'failed'")) { rec.status = 'failed'; rec.wechat_errcode = params[1] ?? -1 }
          }
        }
        return { rows: [], rowCount: 1 }
      }
      if (sql.includes('SELECT remaining_count FROM mi_local.medication_reminder_subscriptions')) {
        const cur = quotas.get(params[0])
        return cur !== undefined ? { rows: [{ remaining_count: cur }], rowCount: 1 } : { rows: [], rowCount: 0 }
      }
      if (sql.includes('SELECT count(*)::integer AS cnt')) {
        let cnt = 0
        for (const rec of deliveries.values()) {
          if (rec.recipient_user_id === params[0] && rec.status === 'skipped_no_quota') cnt++
        }
        return { rows: [{ cnt }], rowCount: 1 }
      }
      if (sql.includes('INSERT INTO mi_local.medication_reminder_subscriptions')) {
        const cur = quotas.get(params[0]) || 0
        const next = Math.min(cur + 1, params[2])
        quotas.set(params[0], next)
        return { rows: [{ remaining_count: next }], rowCount: 1 }
      }
      throw new Error('Unexpected SQL in test: ' + sql)
    },
  }

  let tokenFetches = 0
  let adminAttempt = 0
  const sentToWechat = []
  const warnLogs = []
  const fakeFetch = async (input, init) => {
    const url = String(input)
    if (url.includes('/cgi-bin/stable_token')) {
      tokenFetches++
      return new Response(JSON.stringify({ access_token: `tok-${tokenFetches}`, expires_in: 7200 }), { status: 200 })
    }
    if (url.includes('/cgi-bin/message/subscribe/send')) {
      const payload = JSON.parse(init.body)
      if (payload.touser === 'openid-admin' && adminAttempt === 0) {
        adminAttempt++
        return new Response(JSON.stringify({ errcode: 40001, errmsg: 'expired token' }), { status: 200 })
      }
      if (payload.touser === 'openid-refused') {
        return new Response(JSON.stringify({ errcode: 43101, errmsg: 'user refuse to accept the msg' }), { status: 200 })
      }
      if (payload.touser === 'openid-ratelimit') {
        return new Response(JSON.stringify({ errcode: 45009, errmsg: 'reach max api daily quota limit' }), { status: 200 })
      }
      if (payload.touser === 'openid-flaky') {
        throw new Error('network timeout')
      }
      sentToWechat.push({ url, payload })
      return new Response(JSON.stringify({ errcode: 0, errmsg: 'ok' }), { status: 200 })
    }
    throw new Error('Unexpected fetch URL: ' + url)
  }

  const service = createMedicationReminderService(fakeDb, cfg, {
    fetchImpl: fakeFetch,
    logWarn: (msg) => warnLogs.push(msg),
  })
  // 并发两次执行调度，验证抢占锁与幂等性
  const [runA, runB] = await Promise.all([service.dispatchDueReminders(), service.dispatchDueReminders()])
  assert.equal(runA.sent + runB.sent, 2, '并发执行总计只应发送 2 条，不得重复发送')
  assert.equal(tokenFetches, 2, '遇到 40001 应自动强制刷新一次 token')
  assert.deepEqual(sentToWechat.map((x) => x.payload.touser), ['openid-patient', 'openid-admin'])
  assert.equal(quotas.get('user-patient'), 1)
  assert.equal(quotas.get('user-admin'), 0)
  assert.equal(quotas.get('user-refused'), 0, '43101 应直接清零配额')
  assert.equal(quotas.get('user-ratelimit'), 2, '45009 限流应退还 1 次配额')
  assert.equal(quotas.get('user-flaky'), 2, '网络超时应退还 1 次配额')
  // 日志脱敏校验：绝不泄露 openid、药品名、姓名
  for (const log of warnLogs) {
    assert.doesNotMatch(log, /openid-|降压药|铁剂|鱼油|爷爷|姐姐|爸爸/)
  }
  assert.ok(warnLogs.some((l) => l.includes('errcode=45009')))
  assert.ok(warnLogs.some((l) => l.includes('errcode=43101')))

  // 二次轮询：补足无额度用户配额后应能补发成功，其他已发/失败项不再重发
  quotas.set('user-no-quota', 1)
  const secondRun = await service.dispatchDueReminders()
  assert.equal(secondRun.sent, 1)
  assert.equal(sentToWechat.length, 3)
  assert.equal(sentToWechat[2].payload.touser, 'openid-no-quota')

  // 4. HTTP 路由测试：未授权 401、虚增 count 拒绝 400、合法单次 +1、recentSkippedNoQuota 返回
  const app = Fastify()
  registerMedicationReminders(app, fakeDb, async (req) => {
    if (req.headers.authorization === 'Bearer valid-user') {
      req.user = { sub: 'user-no-quota' }
      return true
    }
    return false
  }, cfg)

  const unauthRes = await app.inject({ method: 'GET', url: '/reminders/medication/status' })
  assert.equal(unauthRes.statusCode, 401)

  const statusRes = await app.inject({
    method: 'GET', url: '/reminders/medication/status', headers: { authorization: 'Bearer valid-user' },
  })
  assert.equal(statusRes.statusCode, 200)
  assert.equal(statusRes.json().configured, true)
  assert.equal(statusRes.json().hasPushChannel, true)

  const inflatedRes = await app.inject({
    method: 'POST', url: '/reminders/medication/subscribe',
    headers: { authorization: 'Bearer valid-user', 'content-type': 'application/json' },
    payload: { templateId: cfg.templateId, count: 5 },
  })
  assert.equal(inflatedRes.statusCode, 400, '必须拒绝客户端放大 count')

  const badTmplRes = await app.inject({
    method: 'POST', url: '/reminders/medication/subscribe',
    headers: { authorization: 'Bearer valid-user', 'content-type': 'application/json' },
    payload: { templateId: 'wrong-template' },
  })
  assert.equal(badTmplRes.statusCode, 400)

  const okSubRes = await app.inject({
    method: 'POST', url: '/reminders/medication/subscribe',
    headers: { authorization: 'Bearer valid-user', 'content-type': 'application/json' },
    payload: { templateId: cfg.templateId },
  })
  assert.equal(okSubRes.statusCode, 200)
  assert.equal(okSubRes.json().remainingCount, 1)
  await app.close()

  // 5. 小程序侧 utils/subscribe.js 单元测试（accept / reject / fail / 日历写入降级）
  const subscribe = require('../utils/subscribe.js')
  const fallbackStatus = await subscribe.getMedicationReminderStatus({})
  assert.equal(fallbackStatus.configured, false)
  assert.equal(fallbackStatus.recentSkippedNoQuota, 0)

  let recorded = null
  const mockCloud = {
    reminders: {
      medicationStatus: async () => ({
        data: {
          enabled: true, configured: true, templateId: 'tmpl_med_01',
          remainingCount: 2, hasPushChannel: true, recentSkippedNoQuota: 1,
        },
        error: null,
      }),
      recordMedicationSubscribe: async (tmpl) => {
        recorded = { tmpl }
        return { data: { ok: true, remainingCount: 3 }, error: null }
      },
    },
  }
  const activeStatus = await subscribe.getMedicationReminderStatus(mockCloud)
  assert.equal(activeStatus.configured, true)
  assert.equal(activeStatus.recentSkippedNoQuota, 1)

  global.wx = {
    requestSubscribeMessage({ tmplIds, success }) {
      success({ [tmplIds[0]]: 'accept' })
    },
  }
  const subAccept = await subscribe.askMedicationSubscribe(mockCloud, 'tmpl_med_01')
  assert.deepEqual(subAccept, { asked: true, accepted: true, registered: true, remainingCount: 3, reason: 'accept' })
  assert.deepEqual(recorded, { tmpl: 'tmpl_med_01' })

  global.wx = {
    requestSubscribeMessage({ tmplIds, success }) {
      success({ [tmplIds[0]]: 'reject' })
    },
  }
  const subReject = await subscribe.askMedicationSubscribe(mockCloud, 'tmpl_med_01')
  assert.deepEqual(subReject, { asked: true, accepted: false, remainingCount: null, reason: 'reject' })

  global.wx = {
    requestSubscribeMessage({ fail }) {
      fail({ errMsg: 'requestSubscribeMessage:fail' })
    },
  }
  const subFail = await subscribe.askMedicationSubscribe(mockCloud, 'tmpl_med_01')
  assert.deepEqual(subFail, { asked: false, accepted: false, remainingCount: null, reason: 'fail' })

  // 手机日历写入：不支持降级与支持重复日程
  delete global.wx
  const calUnsupported = await subscribe.addMedicationPlanToPhoneCalendar({ itemName: '维生素D', freq: 'daily' })
  assert.deepEqual(calUnsupported, { ok: false, addedCount: 0, failedCount: 0, totalCount: 0, isRepeat: false, reason: 'unsupported' })

  let calPayload = null
  global.wx = {
    addPhoneRepeatCalendar(opts) {
      calPayload = opts
      opts.success()
    },
  }
  const calAdded = await subscribe.addMedicationPlanToPhoneCalendar({
    itemName: '降压药', memberName: '奶奶', freq: 'daily', times: ['08:00'], timesText: '08:00',
    startDate: '2026-12-17', endDate: '2026-12-30',
  })
  assert.deepEqual(calAdded, { ok: true, addedCount: 1, failedCount: 0, totalCount: 1, isRepeat: true, reason: 'added_repeat' })
  assert.match(calPayload.title, /降压药/)
  assert.equal(calPayload.repeatInterval, 'day')

  // 5b. 打卡无感续订判定（仅当勾选总是允许且总开关开启时返回 true）
  global.wx = {
    getSetting({ success }) {
      success({ subscriptionsSetting: { mainSwitch: true, itemSettings: { tmpl_med_01: 'accept' } } })
    },
  }
  assert.equal(await subscribe.isMedicationReminderAlwaysAccepted('tmpl_med_01'), true)
  global.wx = {
    getSetting({ success }) {
      success({ subscriptionsSetting: { mainSwitch: true, itemSettings: { tmpl_med_01: 'reject' } } })
    },
  }
  assert.equal(await subscribe.isMedicationReminderAlwaysAccepted('tmpl_med_01'), false)
  delete global.wx

  // 6. 可选 Webhook 通道验证（默认关闭；启用时自动识别企业微信/PushPlus/通用 JSON，零微信额度仍送达且同场次幂等）
  const wecomCfg = readMedicationReminderConfig({
    MI_MED_REMINDER_ENABLED: '1',
    MI_MED_REMINDER_OPENID_KEY: keyHex,
    MI_MED_REMINDER_TEMPLATE_ID: 'mT1mT0nRUUCX37-Sl0N1cnlyOimtId7WkmGr1HH_Ltc',
    MI_MED_REMINDER_API_BASE: 'http://127.0.0.1:3010',
    MI_MED_REMINDER_WEBHOOK_URL: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test-key',
    MI_WECHAT_APP_ID: 'wx1234567890abcdef',
    MI_WECHAT_APP_SECRET: '0123456789abcdef0123456789abcdef',
  })
  const wecomBody = buildWebhookPayload(dueRows[0], wecomCfg)
  assert.equal(wecomBody.msgtype, 'markdown')
  assert.match(String(wecomBody.markdown.content), /维生素D/)

  const webhookHits = []
  const webhookService = createMedicationReminderService(fakeDb, wecomCfg, {
    fetchImpl: async (input, init) => {
      const url = String(input)
      if (url.includes('qyapi.weixin.qq.com')) {
        webhookHits.push(JSON.parse(init.body))
        return new Response(JSON.stringify({ errcode: 0 }), { status: 200 })
      }
      return fakeFetch(input, init)
    },
  })
  // dueRows 中只有 205 (no-channel) 仍在待扫描列表，Webhook 应独立发送 1 次，再次运行不重发
  const wh1 = await webhookService.dispatchDueReminders()
  assert.equal(wh1.webhookSent, 1)
  assert.equal(webhookHits.length, 1)
  const wh2 = await webhookService.dispatchDueReminders()
  assert.equal(wh2.webhookSent, 0)
  assert.equal(webhookHits.length, 1)

  // 7. 企业微信自建应用（微信插件普通微信永久提醒）：无需小程序模板 ID / OpenID 密钥即可独立调度，42001 自动刷新 token，且同场次幂等
  assert.throws(() => readMedicationReminderConfig({
    MI_MED_REMINDER_ENABLED: '1',
    MI_WECOM_CORP_ID: 'ww1234567890abcdef',
  }), /MI_WECOM_AGENT_ID/)

  const wecomAppCfg = readMedicationReminderConfig({
    MI_MED_REMINDER_ENABLED: '1',
    MI_WECOM_CORP_ID: 'ww1234567890abcdef',
    MI_WECOM_AGENT_ID: '1000002',
    MI_WECOM_SECRET: 'wecom_secret_0123456789abcdef',
    MI_WECOM_TO_USER: '@all',
    MI_WECOM_API_BASE: 'http://127.0.0.1:3011',
  })
  assert.equal(wecomAppCfg.enabled, true)
  assert.equal(wecomAppCfg.configured, true)
  assert.equal(wecomAppCfg.subscribeConfigured, false)
  assert.equal(wecomAppCfg.wecomAppConfigured, true)
  assert.equal(wecomAppCfg.openidKey, null)

  const appPayload = buildWecomAppPayload(dueRows[0], wecomAppCfg)
  assert.equal(appPayload.msgtype, 'text', '微信插件普通微信需使用 text 消息类型')
  assert.equal(appPayload.agentid, 1000002)
  assert.equal(appPayload.touser, '@all')
  assert.match(appPayload.text.content, /维生素D/)
  assert.match(appPayload.text.content, /小明/)
  assert.match(appPayload.text.content, /2026年12月16日 08:30/)

  let wecomTokenFetches = 0
  const wecomAppSentPayloads = []
  const wecomDeliveries = new Map()
  let nextWecomId = 1
  const wecomFakeDb = {
    async query(sql, params = []) {
      if (sql.includes('find_due_medication_reminders')) {
        return { rows: [dueRows[0], dueRows[1]], rowCount: 2 } // 同一 dose_id=201 的两个角色行，只应发 1 次应用消息
      }
      if (sql.includes('INSERT INTO mi_local.medication_reminder_deliveries')) {
        const key = `${params[0]}:__wecom_app__`
        if (wecomDeliveries.has(key)) return { rows: [], rowCount: 0 }
        const id = nextWecomId++
        wecomDeliveries.set(key, { id, status: 'sending', errcode: null })
        return { rows: [{ id }], rowCount: 1 }
      }
      if (sql.includes('UPDATE mi_local.medication_reminder_deliveries')) {
        for (const rec of wecomDeliveries.values()) {
          if (rec.id === params[0]) {
            rec.status = sql.includes("status = 'sent'") ? 'sent' : 'failed'
            rec.errcode = sql.includes('wechat_errcode = 0') ? 0 : params[1]
          }
        }
        return { rows: [], rowCount: 1 }
      }
      throw new Error('Unexpected SQL in wecomFakeDb: ' + sql)
    },
  }

  const wecomAppService = createMedicationReminderService(wecomFakeDb, wecomAppCfg, {
    fetchImpl: async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname === '/cgi-bin/gettoken') {
        wecomTokenFetches++
        return new Response(JSON.stringify({ errcode: 0, access_token: `wecom_tok_${wecomTokenFetches}`, expires_in: 7200 }), { status: 200 })
      }
      if (url.pathname === '/cgi-bin/message/send') {
        const tok = url.searchParams.get('access_token')
        if (tok === 'wecom_tok_1') {
          return new Response(JSON.stringify({ errcode: 42001, errmsg: 'access_token expired' }), { status: 200 })
        }
        wecomAppSentPayloads.push(JSON.parse(init.body))
        return new Response(JSON.stringify({ errcode: 0, errmsg: 'ok' }), { status: 200 })
      }
      throw new Error('Unexpected WeCom URL: ' + url.href)
    },
  })

  const wc1 = await wecomAppService.dispatchDueReminders()
  assert.equal(wc1.wecomAppSent, 1)
  assert.equal(wc1.sent, 0)
  assert.equal(wecomTokenFetches, 2, '42001 过期应自动刷新一次 token')
  assert.equal(wecomAppSentPayloads.length, 1, '同一 dose_id 多个收件角色行仅发送 1 次企业微信应用消息')
  assert.equal(wecomDeliveries.get('201:__wecom_app__').status, 'sent')

  const wc2 = await wecomAppService.dispatchDueReminders()
  assert.equal(wc2.wecomAppSent, 0, '重复调度必须幂等不重发')
  assert.equal(wecomAppSentPayloads.length, 1)

  console.log('PASS medication-reminder verification (SQL21, AES-GCM, template 4471, cross-day TZ, 45009/43101/40001, concurrent idempotency, HTTP +1 guard, mini subscribe, silent renewal, calendar, webhook & wecom_app)')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
