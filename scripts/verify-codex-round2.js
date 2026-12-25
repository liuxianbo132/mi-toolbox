// Codex Round 1 复现问题行为回归测试（P0-01 ~ P0-06, P1-02/04/05, P2-01/02）
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const subscribe = require('../utils/subscribe')

const ROOT = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')

async function main() {
  // P0-01: medication.wxml must use record semantics, not assert actual consumption
  const medWxml = read('pages/medication/medication.wxml')
  assert.ok(!medWxml.includes('今天没有需要吃的药'), 'P0-01: remove 今天没有需要吃的药')
  assert.ok(!medWxml.includes('次药已全部吃完'), 'P0-01: remove 次药已全部吃完')
  assert.ok(!medWxml.includes('<text>已服药</text>'), 'P0-01: pill should say 已记录')
  assert.ok(medWxml.includes('今天没有已登记的用药计划'))
  assert.ok(medWxml.includes('均已记录'))
  assert.ok(medWxml.includes('<text>已记录</text>'))

  // P0-02: medication.js reconciles pendingDoseCheck against server status
  const medJs = read('pages/medication/medication.js')
  assert.ok(medJs.includes('addPendingDoseCheck('), 'P0-02: track per-dose pending checks')
  assert.ok(medJs.includes('matched.status === pendingCheck.targetStatus'), 'P0-02: reconcile server status')
  assert.ok(medJs.includes('服务器当前状态与本次操作不一致'), 'P0-02: mismatch message')

  // P0-03: subscribe failure on server registration must NOT report registered=true
  const origWx = global.wx
  try {
    global.wx = {
      requestSubscribeMessage({ tmplIds, success }) {
        success({ [tmplIds[0]]: 'accept' })
      },
    }
    const failCloud = {
      reminders: {
        recordMedicationSubscribe: async () => { throw new Error('timeout') },
      },
    }
    const failRes = await subscribe.askMedicationSubscribe(failCloud, 'tmpl-1')
    assert.equal(failRes.accepted, true)
    assert.equal(failRes.registered, false)
    assert.equal(failRes.remainingCount, null)
    assert.equal(failRes.reason, 'register_unconfirmed')

    const okCloud = {
      reminders: {
        recordMedicationSubscribe: async () => ({ error: null, data: { remainingCount: 3 } }),
      },
    }
    const okRes = await subscribe.askMedicationSubscribe(okCloud, 'tmpl-1')
    assert.equal(okRes.accepted, true)
    assert.equal(okRes.registered, true)
    assert.equal(okRes.remainingCount, 3)

    // P0-04: calendar adds ALL daily times, and marks alternate_day as non-repeating
    const repeatCalls = []
    const singleCalls = []
    global.wx = {
      addPhoneRepeatCalendar(opts) { repeatCalls.push(opts); opts.success() },
      addPhoneCalendar(opts) { singleCalls.push(opts); opts.success() },
    }
    const dailyRes = await subscribe.addMedicationPlanToPhoneCalendar({
      itemName: '示例药品',
      memberName: '妈妈',
      freq: 'daily',
      times: ['08:00', '19:00'],
      startDate: '2026-12-24',
      endDate: '2026-12-30',
    })
    assert.equal(dailyRes.ok, true)
    assert.equal(dailyRes.addedCount, 2)
    assert.equal(dailyRes.totalCount, 2)
    assert.equal(dailyRes.isRepeat, true)
    assert.equal(repeatCalls.length, 2)

    const altRes = await subscribe.addMedicationPlanToPhoneCalendar({
      itemName: '示例药品',
      memberName: '妈妈',
      freq: 'alternate_day',
      times: ['08:00', '19:00'],
      startDate: '2026-12-24',
    })
    assert.equal(altRes.ok, true)
    assert.equal(altRes.addedCount, 2)
    assert.equal(altRes.isRepeat, false)
    assert.equal(singleCalls.length, 2)

    const expiredCalls = []
    global.wx = {
      addPhoneRepeatCalendar(opts) { expiredCalls.push(opts); opts.success() },
      addPhoneCalendar(opts) { expiredCalls.push(opts); opts.success() },
    }
    const expRes = await subscribe.addMedicationPlanToPhoneCalendar({
      itemName: '已结束药品',
      memberName: '妈妈',
      freq: 'daily',
      times: ['08:00'],
      startDate: '2020-01-01',
      endDate: '2020-01-02',
    })
    assert.equal(expRes.ok, false)
    assert.equal(expRes.addedCount, 0)
    assert.equal(expRes.reason, 'expired')
    assert.equal(expiredCalls.length, 0)
  } finally {
    global.wx = origWx
  }

  // Round 2 follow-up checks: home copy, plan-form subscribe guard, cross-household feedback clear, contrast
  assert.ok(!read('pages/home/home.wxml').includes('今天没有要吃的药'))
  assert.ok(read('pages/plan-form/plan-form.js').includes('result.accepted && result.registered'))
  assert.ok(medJs.includes('String(this.feedbackHouseholdId) !== String(hid)'))
  assert.ok(medJs.includes('同步检查并删除旧日程'))
  assert.ok(medWxml.includes('管理计划与提醒'))
  assert.ok(read('app.wxss').includes('--color-primary-light: #e8f5eb;'))

  // P0-05: distinguish missing allergy profile vs missing drug link
  assert.ok(medJs.includes('该成员尚未建立过敏档案'))
  assert.ok(medJs.includes('该药品尚未登记过敏关联'))

  // P0-07 / P1-02 / P1-04 / P2-01: cross-day per-dose queue, confirmed_at, 112rpx touch, auto-care notice
  assert.ok(medJs.includes('mi_pending_dose_checks_v1'))
  assert.ok(medJs.includes('removePendingDoseCheck(householdId, id)'))
  assert.ok(medJs.includes('listPendingChecksForHousehold(hid)'))
  assert.ok(medJs.includes('String(this.data.householdId) !== String(householdId)'))
  assert.ok(medJs.includes('confirmed_at'))
  assert.ok(medJs.includes('careLatestConfirmedTime'))
  assert.ok(medWxml.includes('careLatestConfirmedTime'))
  assert.ok(medWxml.includes('pendingCheckCount > 0'))
  assert.ok(medWxml.includes('reminderStatusError'))
  assert.ok(medWxml.includes('查看过敏档案'))
  assert.ok(medWxml.includes('更正 {{d.memberName}} {{d.time}} 的 {{d.itemName}} 记录'))
  assert.ok(read('app.wxss').includes('min-height: 112rpx;'))
  assert.ok(read('pages/profile/profile.wxss').includes('min-height: 108rpx;'))
  assert.ok(read('pages/home/home.wxml').includes('careModeAutoDetected && !careBannerDismissed'))
  assert.ok(read('sql/23-dose-reconfirm-audit.sql').includes('dose_transition_audit'))
  assert.ok(read('sql/24-plan-dosage-fields.sql').includes('dose_amount'))
  const manifest = JSON.parse(read('sql/migrations.json'))
  for (const name of manifest.late) {
    if (name === '14-wechat-identity') continue
    assert.ok(manifest.drift && manifest.drift[name], `migrations.json.drift missing probe for ${name}`)
  }
  const allowsMissedReconfirm = medJs.includes("d.status === 'missed'") && medJs.includes("canConfirm: (d.status === 'pending' || d.status === 'missed')")
  assert.equal(
    allowsMissedReconfirm,
    manifest.late.includes('23-dose-reconfirm-audit'),
    'frontend missed->taken toggle must match sql/23 enablement in migrations.json.late',
  )
  if (manifest.late.includes('24-plan-dosage-fields')) {
    assert.ok(medJs.includes('dose_amount') && medJs.includes('dose_unit'), 'medication.js must select dosage columns when sql/24 is enabled')
    assert.ok(read('pages/plan-form/plan-form.js').includes('dose_amount'), 'plan-form.js must persist dosage fields when sql/24 is enabled')
    assert.ok(read('utils/export.js').includes('dose_amount'), 'export.js must export dosage columns when sql/24 is enabled')
  }
  assert.ok(read('pages/plan-form/plan-form.js').includes('未建立成员过敏档案，且该药品未登记过敏关联'))
  assert.ok(read('pages/medication/medication.js').includes('剂量未登记，请核对原计划'))
  assert.ok(read('pages/profile/profile.js').includes('仅家庭管理员可导出完整家庭数据'))

  // P0-06: getMedicationReminderStatus returns loadError: true on failure
  const errStatus = await subscribe.getMedicationReminderStatus({
    reminders: {
      medicationStatus: async () => { throw new Error('network down') },
    },
  })
  assert.equal(errStatus.loadError, true)
  const okStatus = await subscribe.getMedicationReminderStatus({
    reminders: {
      medicationStatus: async () => ({ error: null, data: { enabled: true, configured: true, templateId: 't1', remainingCount: 2, hasPushChannel: true } }),
    },
  })
  assert.equal(okStatus.loadError, false)
  assert.equal(okStatus.remainingCount, 2)

  // P0-06: time included in aria-label and correction modal
  assert.ok(medWxml.includes('记录 {{d.memberName}} {{d.time}} 的 {{d.itemName}} 已服用'))
  assert.ok(medJs.includes('将 ${dose.memberName} ${dose.time} 的「${dose.itemName}」更正为未确认状态'))

  // P1-02 / P1-04 / P1-05 / P2-01 / P2-02
  const appJs = read('app.js')
  assert.ok(appJs.includes("if (this.getCareMode() === 'system') this.initCareMode()"))
  assert.ok(read('pages/profile/profile.wxss').includes('.large-text .theme-option { min-height: 108rpx; font-size: 32rpx; }'))
  assert.ok(read('pages/medication/medication.wxss').includes('.large-text .dose-feedback-desc { font-size: 32rpx; }'))
  assert.ok(medWxml.includes('最近计划时段'))
  assert.ok(read('pages/profile/profile.wxml').includes('家庭完整备份 / 物品表格'))

  console.log('PASS: Codex Round 2 behavioral regressions (P0-01..06, P1-02/04/05, P2-01/02)')
}

main().catch((err) => { console.error(err); process.exitCode = 1 })
