import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)

async function main() {
  // 1. 静态核对 SQL 20 与 migrations.json 登记一致性
  const manifest = JSON.parse(readFileSync(resolve('sql/migrations.json'), 'utf8'))
  assert.ok(manifest.late.includes('20-medication-reminders'), '20-medication-reminders 必须登记在 migrations.json.late')
  assert.ok(manifest.drift['20-medication-reminders'], '20-medication-reminders 必须登记 drift 探针')
  const sql20 = readFileSync(resolve('sql/20-medication-reminders.sql'), 'utf8')
  assert.match(sql20, /REVOKE ALL ON TABLE mi_local\.wechat_push_channels FROM PUBLIC, anon, authenticated/)
  assert.match(sql20, /find_due_medication_reminders/)
  assert.match(sql20, /'patient_admin'/)

  // 2. 导入编译后的服务端模块
  const mod = await import('../server/dist/medication-reminder.js')
  const {
    readMedicationReminderConfig,
    encryptOpenId,
    decryptOpenId,
    truncateWechatThing,
    formatWechatTime,
    buildSubscribePayload,
    createMedicationReminderService,
  } = mod

  // 2a. 配置开关与安全边界
  const offCfg = readMedicationReminderConfig({})
  assert.equal(offCfg.enabled, false)
  assert.equal(offCfg.configured, false)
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
    MI_MED_REMINDER_TEMPLATE_ID: 'tmpl_med_reminder_001',
    MI_MED_REMINDER_API_BASE: 'http://127.0.0.1:3010',
    MI_WECHAT_APP_ID: 'wx1234567890abcdef',
    MI_WECHAT_APP_SECRET: '0123456789abcdef0123456789abcdef',
  })
  assert.equal(cfg.configured, true)

  // 2b. AES-256-GCM 加密与 AAD 防跨用户替换
  const enc = encryptOpenId('oX_real_openid_12345', 'user-patient', cfg.openidKey)
  assert.equal(decryptOpenId(enc, 'user-patient', cfg.openidKey), 'oX_real_openid_12345')
  assert.throws(() => decryptOpenId(enc, 'user-other', cfg.openidKey))

  // 2c. 微信字段截断与时区格式化（对齐微信模板 4471：thing2/time3/thing5/thing6）
  assert.equal(truncateWechatThing('阿莫西林克拉维酸钾分散片超长药品名称测试超过二十字符', 20).length, 20)
  assert.equal(formatWechatTime('2026-12-16T00:30:00.000Z', 'Asia/Shanghai'), '2026年12月16日 08:30')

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
  assert.equal(adminPayload.template_id, 'tmpl_med_reminder_001')
  assert.equal(adminPayload.data.thing2.value, '降压药')
  assert.equal(adminPayload.data.time3.value, '2026年12月16日 08:30')
  assert.match(adminPayload.data.thing5.value, /提醒奶奶/)
  assert.equal(adminPayload.data.thing6.value, '奶奶')

  // 3. 端到端调度验证：本人 + 管理员双发、无额度跳过、40001 自动刷新 token、43101 清零配额、网络异常退还额度、二次轮询幂等不重发
  const channels = new Map([
    ['user-patient', encryptOpenId('openid-patient', 'user-patient', cfg.openidKey)],
    ['user-admin', encryptOpenId('openid-admin', 'user-admin', cfg.openidKey)],
    ['user-refused', encryptOpenId('openid-refused', 'user-refused', cfg.openidKey)],
    ['user-flaky', encryptOpenId('openid-flaky', 'user-flaky', cfg.openidKey)],
  ])
  const quotas = new Map([
    ['user-patient', 2],
    ['user-admin', 1],
    ['user-no-quota', 0],
    ['user-refused', 3],
    ['user-flaky', 2],
  ])
  channels.set('user-no-quota', encryptOpenId('openid-no-quota', 'user-no-quota', cfg.openidKey))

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
      throw new Error('Unexpected SQL in test: ' + sql)
    },
  }

  let tokenFetches = 0
  let adminAttempt = 0
  const sentToWechat = []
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
      if (payload.touser === 'openid-flaky') {
        throw new Error('network timeout')
      }
      sentToWechat.push({ url, payload })
      return new Response(JSON.stringify({ errcode: 0, errmsg: 'ok' }), { status: 200 })
    }
    throw new Error('Unexpected fetch URL: ' + url)
  }

  const service = createMedicationReminderService(fakeDb, cfg, { fetchImpl: fakeFetch })
  const firstRun = await service.dispatchDueReminders()
  assert.deepEqual(firstRun, {
    scanned: 6,
    sent: 2,
    skippedNoQuota: 1,
    skippedNoChannel: 1,
    failed: 2,
  })
  assert.equal(tokenFetches, 2, '遇到 40001 应自动强制刷新一次 token')
  assert.deepEqual(sentToWechat.map((x) => x.payload.touser), ['openid-patient', 'openid-admin'])
  assert.equal(quotas.get('user-patient'), 1, '本人发送成功扣减 1 次')
  assert.equal(quotas.get('user-admin'), 0, '管理员发送成功扣减 1 次')
  assert.equal(quotas.get('user-refused'), 0, '43101 应直接清零配额')
  assert.equal(quotas.get('user-flaky'), 2, '网络超时应退还 1 次配额')

  // 二次轮询：已发送/失败不重发；补足无额度用户配额后应能补发成功
  quotas.set('user-no-quota', 1)
  const secondRun = await service.dispatchDueReminders()
  assert.equal(secondRun.sent, 1)
  assert.equal(sentToWechat.length, 3)
  assert.equal(sentToWechat[2].payload.touser, 'openid-no-quota')

  // 4. 小程序侧 utils/subscribe.js 单元测试
  const subscribe = require('../utils/subscribe.js')
  const fallbackStatus = await subscribe.getMedicationReminderStatus({})
  assert.equal(fallbackStatus.configured, false)

  let recorded = null
  const mockCloud = {
    reminders: {
      medicationStatus: async () => ({
        data: { enabled: true, configured: true, templateId: 'tmpl_med_01', remainingCount: 2, hasPushChannel: true },
        error: null,
      }),
      recordMedicationSubscribe: async (tmpl, count) => {
        recorded = { tmpl, count }
        return { data: { ok: true, remainingCount: 3 }, error: null }
      },
    },
  }
  const activeStatus = await subscribe.getMedicationReminderStatus(mockCloud)
  assert.equal(activeStatus.configured, true)
  assert.equal(activeStatus.remainingCount, 2)

  global.wx = {
    requestSubscribeMessage({ tmplIds, success }) {
      success({ [tmplIds[0]]: 'accept' })
    },
  }
  const subResult = await subscribe.askMedicationSubscribe(mockCloud, 'tmpl_med_01')
  assert.deepEqual(subResult, { asked: true, accepted: true, remainingCount: 3 })
  assert.deepEqual(recorded, { tmpl: 'tmpl_med_01', count: 1 })

  const emptyResult = await subscribe.askMedicationSubscribe(mockCloud, '')
  assert.deepEqual(emptyResult, { asked: false, accepted: false, remainingCount: null })
  delete global.wx

  console.log('PASS medication-reminder verification (SQL20, AES-GCM, stable_token, patient+admin dispatch, quota/idempotency, mini subscribe)')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
