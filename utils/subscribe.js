// 订阅消息授权收集（一次性授权）：埋点位置＝录入成功后 / 看板首屏（M1）；打卡完成埋点属 M2。
// 授权结果不影响业务流程：拒绝/失败均静默，推送失败时由看板红点兜底（契约·推送链路）。

// TODO(等总控下发): 「临期提醒」订阅消息模板 id。未下发前保持空串，调用方拿到的返回为 false，授权弹窗静默跳过。
const EXPIRY_TEMPLATE_ID = ''

// 返回 true 表示实际发起了授权弹窗（调用方可据此决定是否记录"已询问"标记）
function askExpirySubscribe() {
  if (!EXPIRY_TEMPLATE_ID) return false
  if (typeof wx === 'undefined' || !wx.requestSubscribeMessage) return false
  try {
    wx.requestSubscribeMessage({
      tmplIds: [EXPIRY_TEMPLATE_ID],
      complete: function () {},
    })
    return true
  } catch (e) {
    // 非用户手势上下文调用可能抛错：授权是可选增强，静默忽略
    return false
  }
}

const DEFAULT_MEDICATION_REMINDER_STATUS = {
  enabled: false,
  configured: false,
  templateId: '',
  remainingCount: 0,
  hasPushChannel: false,
  recentSkippedNoQuota: 0,
  loadError: false,
}

async function getMedicationReminderStatus(cloud) {
  if (!cloud || !cloud.reminders || typeof cloud.reminders.medicationStatus !== 'function') {
    return { ...DEFAULT_MEDICATION_REMINDER_STATUS }
  }
  try {
    const res = await cloud.reminders.medicationStatus()
    if (!res || res.error || !res.data) return { ...DEFAULT_MEDICATION_REMINDER_STATUS, loadError: true }
    return {
      enabled: !!res.data.enabled,
      configured: !!res.data.configured,
      templateId: typeof res.data.templateId === 'string' ? res.data.templateId : '',
      remainingCount: Number(res.data.remainingCount || 0),
      hasPushChannel: !!res.data.hasPushChannel,
      recentSkippedNoQuota: Number(res.data.recentSkippedNoQuota || 0),
      loadError: false,
    }
  } catch (e) {
    return { ...DEFAULT_MEDICATION_REMINDER_STATUS, loadError: true }
  }
}

// 必须在用户明确点击手势内同步触发 wx.requestSubscribeMessage；拒绝/异常均静默降级，不阻塞业务流程。
function askMedicationSubscribe(cloud, templateId) {
  const id = typeof templateId === 'string' ? templateId.trim() : ''
  if (!id || typeof wx === 'undefined' || !wx.requestSubscribeMessage) {
    return Promise.resolve({ asked: false, accepted: false, remainingCount: null, reason: 'unavailable' })
  }
  return new Promise((resolve) => {
    try {
      wx.requestSubscribeMessage({
        tmplIds: [id],
        success: async (res) => {
          const decision = res && res[id]
          const accepted = decision === 'accept'
          if (!accepted) {
            resolve({ asked: true, accepted: false, remainingCount: null, reason: decision || 'reject' })
            return
          }
          let remainingCount = null
          let registered = false
          if (cloud && cloud.reminders && typeof cloud.reminders.recordMedicationSubscribe === 'function') {
            try {
              const saved = await cloud.reminders.recordMedicationSubscribe(id)
              if (saved && !saved.error && saved.data && typeof saved.data.remainingCount === 'number') {
                remainingCount = saved.data.remainingCount
                registered = true
              }
            } catch (e) {}
          }
          resolve({ asked: true, accepted: true, registered, remainingCount, reason: registered ? 'accept' : 'register_unconfirmed' })
        },
        fail: () => resolve({ asked: false, accepted: false, remainingCount: null, reason: 'fail' }),
      })
    } catch (e) {
      resolve({ asked: false, accepted: false, remainingCount: null, reason: 'error' })
    }
  })
}

// 长期规律服药的强提醒补充：逐时段写入手机系统日历（禁止为已结束疗程新增提醒，隔天严格对齐偶数日差）。
function addSingleCalendarEvent(plan, timeStr, description, title) {
  const [hh, mm] = String(timeStr || '08:00').split(':').map((n) => Number(n) || 0)
  const now = new Date()
  const baseDate = plan && plan.startDate ? new Date(plan.startDate + 'T00:00:00') : new Date(now)
  const start = Number.isNaN(baseDate.getTime()) ? new Date(now) : new Date(baseDate)
  start.setHours(hh, mm, 0, 0)
  const endDateObj = plan && plan.endDate ? new Date(plan.endDate + 'T23:59:59') : null
  const hasEnd = endDateObj && !Number.isNaN(endDateObj.getTime())
  if (hasEnd && endDateObj.getTime() < now.getTime()) {
    return Promise.resolve({ ok: false, isRepeat: false, expired: true })
  }
  const stepDays = plan && plan.freq === 'alternate_day' ? 2 : 1
  if (start.getTime() < now.getTime()) {
    const diffMs = now.getTime() - start.getTime()
    const stepMs = stepDays * 24 * 60 * 60 * 1000
    const steps = Math.ceil(diffMs / stepMs)
    start.setDate(start.getDate() + steps * stepDays)
  }
  if (hasEnd && start.getTime() > endDateObj.getTime()) {
    return Promise.resolve({ ok: false, isRepeat: false, expired: true })
  }
  const startTime = Math.floor(start.getTime() / 1000)
  const endTime = startTime + 15 * 60

  return new Promise((resolve) => {
    try {
      if (wx.addPhoneRepeatCalendar && plan && plan.freq === 'daily') {
        wx.addPhoneRepeatCalendar({
          title,
          startTime,
          endTime,
          description,
          alarm: true,
          alarmOffset: 0,
          repeatInterval: 'day',
          ...(hasEnd ? { repeatEndTime: Math.floor(endDateObj.getTime() / 1000) } : {}),
          success: () => resolve({ ok: true, isRepeat: true }),
          fail: () => resolve({ ok: false, isRepeat: true }),
        })
        return
      }
      wx.addPhoneCalendar({
        title,
        startTime,
        endTime,
        description,
        alarm: true,
        alarmOffset: 0,
        success: () => resolve({ ok: true, isRepeat: false }),
        fail: () => resolve({ ok: false, isRepeat: false }),
      })
    } catch (e) {
      resolve({ ok: false, isRepeat: false })
    }
  })
}

async function addMedicationPlanToPhoneCalendar(plan) {
  if (typeof wx === 'undefined' || (!wx.addPhoneRepeatCalendar && !wx.addPhoneCalendar)) {
    return { ok: false, addedCount: 0, failedCount: 0, totalCount: 0, isRepeat: false, reason: 'unsupported' }
  }
  const times = plan && Array.isArray(plan.times) && plan.times.length ? plan.times.filter(Boolean) : ['08:00']
  const title = '服药提醒：' + (plan && plan.itemName ? plan.itemName : '家庭药品')
  const baseDesc = (plan && plan.memberName ? '服药人：' + plan.memberName + '；' : '') + '来自小咪掌家记（请以医嘱为准）'
  let addedCount = 0
  let failedCount = 0
  let expiredCount = 0
  let isRepeat = false
  for (const t of times) {
    const res = await addSingleCalendarEvent(plan, t, `时段：${t}；${baseDesc}`, title)
    if (res.isRepeat) isRepeat = true
    if (res.expired) expiredCount += 1
    else if (res.ok) addedCount += 1
    else failedCount += 1
  }
  if (addedCount === 0 && expiredCount === times.length) {
    return { ok: false, addedCount: 0, failedCount: 0, totalCount: times.length, isRepeat: false, reason: 'expired' }
  }
  return {
    ok: addedCount > 0,
    addedCount,
    failedCount,
    totalCount: times.length,
    isRepeat,
    reason: addedCount === 0 ? 'cancelled_or_denied' : (failedCount > 0 ? 'partial' : (isRepeat ? 'added_repeat' : 'added_single')),
  }
}

// 查询用户是否已勾选“总是保持以上选择”，仅勾选时允许在打卡时无感静默续订（不弹窗打扰）。
function isMedicationReminderAlwaysAccepted(templateId) {
  const id = typeof templateId === 'string' ? templateId.trim() : ''
  if (!id || typeof wx === 'undefined' || !wx.getSetting) return Promise.resolve(false)
  return new Promise((resolve) => {
    try {
      wx.getSetting({
        withSubscriptions: true,
        success: (res) => {
          const settings = res && res.subscriptionsSetting
          const items = settings && settings.itemSettings
          resolve(!!(settings && settings.mainSwitch !== false && items && items[id] === 'accept'))
        },
        fail: () => resolve(false),
      })
    } catch (e) {
      resolve(false)
    }
  })
}

module.exports = {
  askExpirySubscribe,
  EXPIRY_TEMPLATE_ID,
  getMedicationReminderStatus,
  askMedicationSubscribe,
  isMedicationReminderAlwaysAccepted,
  addMedicationPlanToPhoneCalendar,
}
