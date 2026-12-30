const { cloud } = require('../../utils/cloud')
const { indexAllergyMatches } = require('../../utils/allergy')
const { toDateOnly } = require('../../utils/date')
const { itemIllustration } = require('../../utils/constants')
const {
  getMedicationReminderStatus,
  askMedicationSubscribe,
  isMedicationReminderAlwaysAccepted,
  addMedicationPlanToPhoneCalendar,
} = require('../../utils/subscribe')
const theme = require('../../utils/theme')
const { triggerCareHaptic } = require('../../utils/care-mode')
const { enableShareMenu, buildAppShare, buildTimelineShare } = require('../../utils/share')

const FREQ_LABEL = { daily: '每天', alternate_day: '隔天' }
const PLAN_STATUS_LABEL = { active: '进行中', finished: '已结束', cancelled: '已取消' }
const DOSE_STATUS_LABEL = { pending: '待确认', taken: '已记录', missed: '未确认' }
const RPC_ERRORS = {
  forbidden_allergy: '服药人的档案匹配禁用关联，打卡未记录',
  invalid_transition: '记录状态已变化，请查看最新记录',
  schedule_changed: '计划已变化，请查看最新记录',
  not_found: '记录不存在或已移除',
  forbidden_household: '无权操作该记录',
  not_signed_in: '登录状态已失效，请重新登录',
}

const PENDING_DOSE_CHECKS_KEY = 'mi_pending_dose_checks_v1'
const REDUCED_MOTION_KEY = 'mi_reduced_motion'

function reducedMotion() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const value = wx.getStorageSync(REDUCED_MOTION_KEY)
      return value === true || value === 'true' || value === 1 || value === '1'
    }
  } catch (_) {}
  return false
}

function readPendingDoseChecks() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const raw = wx.getStorageSync(PENDING_DOSE_CHECKS_KEY)
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
    }
  } catch (_) {}
  return {}
}

function writePendingDoseChecks(map) {
  try {
    if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
      const keys = Object.keys(map || {})
      wx.setStorageSync(PENDING_DOSE_CHECKS_KEY, keys.length ? map : '')
    }
  } catch (_) {}
}

function currentUserId() {
  try {
    const app = typeof getApp === 'function' ? getApp() : null
    return (app && app.storedUserId) ? String(app.storedUserId) : 'anon'
  } catch (_) {
    return 'anon'
  }
}

function addPendingDoseCheck(entry) {
  const map = readPendingDoseChecks()
  const uid = entry.userId || currentUserId()
  map[uid + ':' + entry.householdId + ':' + entry.doseId] = {
    userId: uid,
    householdId: entry.householdId,
    doseId: entry.doseId,
    targetStatus: entry.targetStatus,
    time: entry.time || '',
  }
  writePendingDoseChecks(map)
  return map
}

function removePendingDoseCheck(householdId, doseId, userId) {
  const map = readPendingDoseChecks()
  const uid = userId || currentUserId()
  const key = uid + ':' + householdId + ':' + doseId
  const legacyKey = householdId + ':' + doseId
  let changed = false
  if (key in map) { delete map[key]; changed = true }
  if (legacyKey in map) { delete map[legacyKey]; changed = true }
  if (changed) writePendingDoseChecks(map)
  return map
}

function listPendingChecksForHousehold(householdId, userId) {
  const map = readPendingDoseChecks()
  const uid = userId || currentUserId()
  return Object.values(map).filter((e) => e && String(e.householdId) === String(householdId) && (!e.userId || String(e.userId) === uid))
}

function formatHM(iso) {
  const d = new Date(iso)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

Page({
  data: {
    largeText: false,
    motionClass: '',
    authState: 'checking',
    loginLoading: false,
    loginError: '',
    householdId: null,
    todayText: '',
    timeline: [],
    careActiveDoses: [],
    careTakenDoses: [],
    careLatestTakenTime: '',
    careLatestConfirmedTime: '',
    doseFeedback: null,
    pendingCheckCount: 0,
    showTakenInCare: false,
    showFamilyManage: false,
    activePlans: [],
    historyPlans: [],
    loadState: 'loading',
    loadError: '',
    allergyState: 'loading',
    doseBusyId: null,
    planBusy: false,
    showHistory: false,
    progress: { taken: 0, pending: 0, missed: 0, percent: 0 },
    reminderConfigured: false,
    reminderStatusError: false,
    reminderTemplateId: '',
    reminderRemaining: 0,
    reminderHasChannel: false,
    reminderSkippedNoQuota: 0,
    reminderStatusLabel: '',
    reminderBusy: false,
  },

  onShow() {
    enableShareMenu()
    theme.applyPage(this)
    const tabBar = this.getTabBar && this.getTabBar()
    if (tabBar) tabBar.sync('medication')
    this.setData({ largeText: getApp().globalData.largeText, motionClass: reducedMotion() ? 'motion-off' : '' })
    this.restore()
  },

  async restore() {
    const requestId = this.loadId = (this.loadId || 0) + 1
    const storedUid = getApp().storedUserId
    const keepView = this.data.authState === 'ready' && !!this.data.householdId && !!this.medUserId && this.medUserId === storedUid
    if (!keepView) {
      this.setData({ authState: 'checking', householdId: null, loadError: '' })
    }
    try {
      const { data: session, error } = await getApp().ensureSession()
      if (requestId !== this.loadId) return
      if (error) throw error
      const uid = session && session.user && session.user.id
      if (!uid) {
        this.medUserId = ''
        this.setData({ authState: 'signed-out', householdId: null })
        return
      }
      const { data: mine, error: householdError } = await cloud.database
        .from('members')
        .select('household_id')
        .eq('owner_id', uid)
        .is('left_at', null)
        .limit(1)
      if (requestId !== this.loadId) return
      if (householdError) throw householdError
      const row = mine && mine[0]
      if (!row) {
        this.medUserId = uid
        this.setData({ authState: 'no-household', householdId: null })
        return
      }
      const sameView = keepView && this.medUserId === uid && String(this.data.householdId) === String(row.household_id)
      this.medUserId = uid
      if (!sameView) this.setData({ authState: 'ready', householdId: row.household_id })
      await this.loadAll(row.household_id, sameView)
    } catch (e) {
      if (requestId !== this.loadId) return
      this.medUserId = ''
      this.setData({ authState: 'error', loadError: '家庭信息暂时无法加载，请重试' })
    }
  },

  retryload() {
    if (this.data.householdId) this.loadAll(this.data.householdId)
    else this.restore()
  },

  gohome() {
    wx.switchTab({ url: '/pages/home/home' })
  },

  async onWechatLogin() {
    if (this.data.loginLoading) return
    this.setData({ loginLoading: true, loginError: '' })
    const res = await getApp().loginWithWechat()
    this.setData({ loginLoading: false })
    if (res.error || !res.data) {
      this.setData({ loginError: (res.error && res.error.message) || '登录失败' })
      return
    }
    this.restore()
  },

  async loadAll(hid, silent = false) {
    const requestId = this.loadId = (this.loadId || 0) + 1
    const now = new Date()
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString()
    const patch = { todayText: now.getMonth() + 1 + '月' + now.getDate() + '日' }
    if (!silent || this.data.loadState !== 'ready') {
      patch.loadState = 'loading'
      patch.loadError = ''
      patch.allergyState = 'loading'
    }
    this.setData(patch)

    try {
      const [memberRes, itemRes, doseRes, planRes, allergyRes, linkRes] = await Promise.all([
        cloud.database.from('members').select('id, nickname, left_at').eq('household_id', hid),
        // 软删除药品仍用于历史记录的名称映射。
        cloud.database.from('items').select('id, name, is_deleted').eq('household_id', hid),
        cloud.database.from('medication_doses')
          .select('id, plan_id, scheduled_at, status, confirmed_at')
          .eq('household_id', hid)
          .gte('scheduled_at', start)
          .lt('scheduled_at', end)
          .order('scheduled_at', { ascending: true }),
        cloud.database.from('medication_plans')
          .select('id, item_id, member_id, times, freq, start_date, end_date, status, spec, dose_amount, dose_unit')
          .eq('household_id', hid)
          .order('created_at', { ascending: false }),
        cloud.database.from('allergies').select('member_id, allergen').eq('household_id', hid),
        cloud.database.from('drug_allergy_links').select('item_id, allergen, kind').eq('household_id', hid),
      ])
      if (requestId !== this.loadId) return
      if (memberRes.error || itemRes.error || doseRes.error || planRes.error) {
        this.setData({ loadState: 'error', loadError: '用药安排暂时无法加载，请重试' })
        return
      }

      const members = new Map((memberRes.data || []).map((m) => [String(m.id), m]))
      const items = new Map((itemRes.data || []).map((i) => [String(i.id), i]))
      const plans = planRes.data || []
      const planMap = new Map(plans.map((p) => [String(p.id), p]))
      const allergyState = allergyRes.error || linkRes.error ||
        !Array.isArray(allergyRes.data) || !Array.isArray(linkRes.data) ? 'error' : 'ready'
      const matches = allergyState === 'ready' ? indexAllergyMatches(allergyRes.data, linkRes.data) : new Map()
      const memberAllergySet = new Set(allergyState === 'ready' ? allergyRes.data.map((a) => String(a.member_id)) : [])
      const itemLinkSet = new Set(allergyState === 'ready' ? linkRes.data.map((l) => String(l.item_id)) : [])

      function describePlan(plan) {
        const p = plan || {}
        const item = items.get(String(p.item_id))
        const member = members.get(String(p.member_id))
        const kind = allergyState === 'ready' && item && member
          ? matches.get(p.item_id + '|' + p.member_id) || ''
          : 'unknown'
        let allergyCheckNote = ''
        if (allergyState === 'ready' && !kind) {
          const hasProfile = memberAllergySet.has(String(p.member_id))
          const hasLink = itemLinkSet.has(String(p.item_id))
          if (!hasProfile && !hasLink) allergyCheckNote = '未登记过敏档案与药品关联，请核对'
          else if (!hasProfile) allergyCheckNote = '该成员尚未建立过敏档案，无法完成核对'
          else if (!hasLink) allergyCheckNote = '该药品尚未登记过敏关联，无法完成核对'
        }
        const dosageParts = [p.spec, p.dose_amount ? p.dose_amount + (p.dose_unit || '') : ''].filter(Boolean)
        const dosageText = dosageParts.length ? dosageParts.join(' · ') : '剂量未登记，请核对原计划'
        return {
          itemName: item ? item.name : '未知药品',
          itemIllu: itemIllustration(item && item.name, 'medicine'),
          memberName: member ? member.nickname || '成员' : '未知成员',
          itemUnavailable: !!(item && item.is_deleted),
          memberArchived: !!(member && member.left_at),
          conflictKind: kind,
          conflictLabel: { forbidden: '档案匹配禁用关联', caution: '档案匹配慎用关联', unknown: '关联未核对' }[kind] || '',
          allergyCheckNote,
          dosageText,
        }
      }

      const progress = { taken: 0, pending: 0, missed: 0, percent: 0 }
      const timeline = (doseRes.data || []).map((d) => {
        const plan = planMap.get(String(d.plan_id))
        const info = describePlan(plan)
        if (d.status === 'taken') progress.taken++
        if (d.status === 'pending') progress.pending++
        if (d.status === 'missed') progress.missed++
        return {
          ...info,
          id: d.id,
          time: formatHM(d.scheduled_at),
          confirmedAt: d.confirmed_at || '',
          confirmedTime: d.confirmed_at ? formatHM(d.confirmed_at) : '',
          status: d.status,
          statusLabel: DOSE_STATUS_LABEL[d.status] || '状态未知',
          statusClass: d.status === 'taken' ? 'tag-green' : d.status === 'missed' ? 'tag-red' : 'dose-status',
          cannotConfirm: info.itemUnavailable ? '药品已移入回收站' : info.memberArchived ? '服药人已退出家庭' : '',
          canConfirm: (d.status === 'pending' || d.status === 'missed') && !info.itemUnavailable && !info.memberArchived &&
            info.conflictKind !== 'forbidden' && info.conflictKind !== 'unknown',
          canCorrect: d.status === 'taken',
        }
      })
      if (timeline.length) progress.percent = Math.round(progress.taken * 100 / timeline.length)

      const activePlans = []
      const historyPlans = []
      const today = toDateOnly(now)
      plans.forEach((p) => {
        const info = describePlan(p)
        const expired = p.status === 'active' && p.end_date && p.end_date < today
        const view = {
          ...info,
          id: p.id,
          times: Array.isArray(p.times) ? p.times : [],
          freq: p.freq,
          startDate: p.start_date,
          endDate: p.end_date || '',
          timesText: (p.times || []).join(' / '),
          freqLabel: FREQ_LABEL[p.freq] || '频次未知',
          courseText: p.start_date + ' 至 ' + (p.end_date || '未设结束日期'),
          statusLabel: expired ? '疗程已到期' : PLAN_STATUS_LABEL[p.status] || '状态未知',
          canManage: p.status === 'active',
        }
        if (view.canManage && !expired) activePlans.push(view)
        else historyPlans.push(view)
      })

      const careActiveDoses = timeline.filter((d) => d.status === 'pending' || d.status === 'missed')
      const careTakenDoses = timeline.filter((d) => d.status === 'taken')
      const careLatestTakenTime = careTakenDoses.length ? careTakenDoses[careTakenDoses.length - 1].time : ''
      const confirmedSorted = careTakenDoses
        .filter((d) => d.confirmedAt)
        .sort((a, b) => String(b.confirmedAt).localeCompare(String(a.confirmedAt)))
      const careLatestConfirmedTime = confirmedSorted.length ? confirmedSorted[0].confirmedTime : ''
      let nextDoseFeedback = this.data.doseFeedback
      if (this.feedbackHouseholdId && String(this.feedbackHouseholdId) !== String(hid)) {
        this.feedbackHouseholdId = null
        nextDoseFeedback = null
      }
      const pendingList = listPendingChecksForHousehold(hid)
      for (const pendingCheck of pendingList) {
        let matched = timeline.find((d) => String(d.id) === String(pendingCheck.doseId))
        // 跨日查询兜底：当天时间线未包含该记录时，按 ID 直接核对服务器状态。
        if (!matched) {
          try {
            const single = await cloud.database.from('medication_doses')
              .select('id, status, confirmed_at')
              .eq('household_id', hid)
              .eq('id', pendingCheck.doseId)
              .limit(1)
            if (requestId !== this.loadId) return
            const row = single && !single.error && Array.isArray(single.data) ? single.data[0] : null
            if (row) matched = { id: row.id, status: row.status, statusLabel: DOSE_STATUS_LABEL[row.status] || '状态未知' }
          } catch (_) {
            if (requestId !== this.loadId) return
          }
        }
        if (matched && matched.status === pendingCheck.targetStatus) {
          removePendingDoseCheck(hid, pendingCheck.doseId)
          this.feedbackHouseholdId = hid
          nextDoseFeedback = {
            kind: 'confirmed',
            title: pendingCheck.targetStatus === 'taken'
              ? `已确认 ${pendingCheck.time || ''} 的用药记录已保存`
              : `已确认 ${pendingCheck.time || ''} 的记录已更正为未确认`,
            desc: '服务器已确认保存，仅记录本次勾选；如有误点可随时改回。',
          }
        } else if (matched) {
          nextDoseFeedback = {
            kind: 'unconfirmed',
            title: '服务器当前状态与本次操作不一致',
            desc: `当前状态为「${matched.statusLabel}」。若网络仍在延迟写入，请稍后再次点击查询保存结果。`,
          }
        }
      }
      const pendingCheckCount = listPendingChecksForHousehold(hid).length
      if (requestId !== this.loadId) return
      this.setData({
        loadState: 'ready',
        allergyState,
        timeline,
        careActiveDoses,
        careTakenDoses,
        careLatestTakenTime,
        careLatestConfirmedTime,
        doseFeedback: nextDoseFeedback,
        pendingCheckCount,
        activePlans,
        historyPlans,
        progress,
      })
      this.refreshReminderStatus(requestId)
    } catch (e) {
      if (requestId !== this.loadId) return
      this.setData({ loadState: 'error', loadError: '用药安排暂时无法加载，请重试' })
    }
  },

  buildReminderLabel(hasChannel, remaining, skipped) {
    if (!hasChannel) return '微信提醒不可用（请使用微信登录）'
    if (remaining > 0) return '微信通知已获授权（余 ' + remaining + ' 次 · 点此再续订）'
    if (skipped > 0) return '需要再次订阅（近期有提醒因无资格未发出）'
    return '需要再次订阅（每次授权发 1 条微信提醒）'
  },

  async refreshReminderStatus(requestId) {
    const status = await getMedicationReminderStatus(cloud)
    if (requestId !== this.loadId) return
    if (status.loadError) {
      this.setData({ reminderStatusError: true })
      return
    }
    const configured = !!(status.enabled && status.configured && status.templateId)
    const remaining = Number(status.remainingCount || 0)
    const hasChannel = !!status.hasPushChannel
    const skipped = Number(status.recentSkippedNoQuota || 0)
    this.setData({
      reminderStatusError: false,
      reminderConfigured: configured,
      reminderTemplateId: status.templateId || '',
      reminderRemaining: remaining,
      reminderHasChannel: hasChannel,
      reminderSkippedNoQuota: skipped,
      reminderStatusLabel: configured ? this.buildReminderLabel(hasChannel, remaining, skipped) : '',
    })
    this.reminderAlwaysAccepted = configured && hasChannel
      ? await isMedicationReminderAlwaysAccepted(status.templateId)
      : false
  },

  async subscribeMedicationReminder() {
    if (this.data.reminderBusy || !this.data.reminderConfigured || !this.data.reminderTemplateId) return
    if (!this.data.reminderHasChannel) {
      wx.showToast({ title: '请先使用微信登录以启用提醒', icon: 'none' })
      return
    }
    this.setData({ reminderBusy: true })
    try {
      const result = await askMedicationSubscribe(cloud, this.data.reminderTemplateId)
      if (result.accepted && result.registered && typeof result.remainingCount === 'number') {
        const nextCount = result.remainingCount
        this.setData({
          reminderRemaining: nextCount,
          reminderStatusLabel: this.buildReminderLabel(true, nextCount, this.data.reminderSkippedNoQuota),
        })
        this.reminderAlwaysAccepted = await isMedicationReminderAlwaysAccepted(this.data.reminderTemplateId)
        wx.showToast({ title: '已续订 1 次提醒（余 ' + nextCount + ' 次）', icon: 'none' })
      } else if (result.accepted && !result.registered) {
        wx.showToast({ title: '微信已授权，提醒资格尚未确认', icon: 'none' })
      } else if (result.asked) {
        wx.showToast({ title: '未开启本次提醒', icon: 'none' })
      }
    } finally {
      this.setData({ reminderBusy: false })
    }
  },

  confirmDose(e) {
    const id = e.currentTarget.dataset.id
    if (this.data.loadState !== 'ready' || this.data.doseBusyId !== null) return
    const dose = this.data.timeline.find((d) => d.id === id)
    if (!dose || !dose.canConfirm) return
    // 仅当用户已勾选微信“总是保持以上选择”时，打卡顺手无感续订 1 次，零弹窗打扰。
    if (this.reminderAlwaysAccepted && this.data.reminderConfigured && this.data.reminderHasChannel && this.data.reminderTemplateId) {
      askMedicationSubscribe(cloud, this.data.reminderTemplateId).then((res) => {
        if (res && res.accepted && typeof res.remainingCount === 'number') {
          this.setData({
            reminderRemaining: res.remainingCount,
            reminderStatusLabel: this.buildReminderLabel(true, res.remainingCount, this.data.reminderSkippedNoQuota),
          })
        }
      })
    }
    this.transitionDose(id, 'taken')
  },

  correctDose(e) {
    const id = e.currentTarget.dataset.id
    if (this.data.loadState !== 'ready' || this.data.doseBusyId !== null) return
    const dose = this.data.timeline.find((d) => d.id === id)
    if (!dose) return
    wx.showModal({
      title: '更正记录',
      content: `将 ${dose.memberName} ${dose.time} 的「${dose.itemName}」更正为未确认状态（不代表实际未服药）。确认是误操作后再更正。`,
      confirmText: '确认更正',
      confirmColor: '#C4271E',
      success: (res) => {
        if (res.confirm) this.transitionDose(id, 'missed')
      },
    })
  },

  async transitionDose(id, targetStatus) {
    const householdId = this.data.householdId
    if (!householdId || this.data.loadState !== 'ready' || this.data.doseBusyId !== null) return
    const dose = this.data.timeline.find((d) => d.id === id)
    if (!dose || !(targetStatus === 'taken' ? dose.canConfirm : dose.canCorrect)) return

    this.setData({ doseBusyId: id })
    try {
      const { data, error } = await cloud.database.rpc('transition_dose', {
        p_dose_id: id,
        p_target_status: targetStatus,
      })
      if (String(this.data.householdId) !== String(householdId)) return
      if (error) throw error
      if (data === 'ok') {
        removePendingDoseCheck(householdId, id)
        this.feedbackHouseholdId = householdId
        triggerCareHaptic(this.data.largeText, 'medium')
        const title = targetStatus === 'taken'
          ? `已记录 ${dose.memberName} ${dose.time} 的用药（${dose.itemName}）`
          : `已更正 ${dose.memberName} ${dose.time} 的记录为未确认`
        this.setData({
          pendingCheckCount: listPendingChecksForHousehold(householdId).length,
          doseFeedback: {
            kind: 'confirmed',
            title,
            desc: '仅记录本次勾选，误点可随时改回。',
          },
        })
        wx.showToast({ title: targetStatus === 'taken' ? '已记录' : '已更正为未确认', icon: 'success' })
      } else {
        removePendingDoseCheck(householdId, id)
        const msg = RPC_ERRORS[data] || '暂时无法更新记录'
        this.setData({
          pendingCheckCount: listPendingChecksForHousehold(householdId).length,
          doseFeedback: {
            kind: 'unconfirmed',
            title: '本次记录未保存',
            desc: msg,
          },
        })
        wx.showToast({ title: msg, icon: 'none' })
      }
    } catch (e) {
      if (String(this.data.householdId) !== String(householdId)) return
      addPendingDoseCheck({ householdId, doseId: id, targetStatus, time: dose.time })
      this.setData({
        pendingCheckCount: listPendingChecksForHousehold(householdId).length,
        doseFeedback: {
          kind: 'unconfirmed',
          title: '本次记录尚未确认保存',
          desc: '网络连接异常。请先查询保存结果，避免重复提交。',
        },
      })
      wx.showToast({ title: '同步结果未确认，请先查询记录', icon: 'none' })
    } finally {
      if (this.data.householdId === householdId) await this.loadAll(householdId)
      this.setData({ doseBusyId: null })
    }
  },

  goadherence() {
    wx.navigateTo({ url: '/pages/adherence/adherence' })
  },

  goallergy() {
    wx.navigateTo({ url: '/pages/allergy/allergy' })
  },

  goNewPlan() {
    wx.navigateTo({ url: '/pages/plan-form/plan-form' })
  },

  toggleHistory() {
    triggerCareHaptic(this.data.largeText, 'light')
    this.setData({ showHistory: !this.data.showHistory })
  },

  toggleTakenInCare() {
    triggerCareHaptic(this.data.largeText, 'light')
    this.setData({ showTakenInCare: !this.data.showTakenInCare })
  },

  toggleFamilyManage() {
    triggerCareHaptic(this.data.largeText, 'light')
    this.setData({ showFamilyManage: !this.data.showFamilyManage })
  },

  openPlanActions(e) {
    const id = e.currentTarget.dataset.id
    if (this.data.planBusy || this.data.loadState !== 'ready' || !this.canManagePlan(id)) return
    const plan = this.data.activePlans.concat(this.data.historyPlans).find((p) => p.id === id)
    wx.showActionSheet({
      itemList: ['编辑计划', '加入手机日历', '取消计划'],
      success: (res) => {
        if (res.tapIndex === 0) wx.navigateTo({ url: '/pages/plan-form/plan-form?id=' + id })
        if (res.tapIndex === 1 && plan) this.addPlanToCalendar(plan)
        if (res.tapIndex === 2) this.cancelPlan(id)
      },
    })
  },

  async addPlanToCalendar(plan) {
    const result = await addMedicationPlanToPhoneCalendar(plan)
    if (result.ok) {
      const freqNote = result.isRepeat ? '每日提醒' : '单次提醒（隔天需按需补充）'
      wx.showToast({ title: `已写入 ${result.addedCount}/${result.totalCount} 个时段的${freqNote}`, icon: 'none' })
    } else if (result.reason === 'expired') {
      wx.showToast({ title: '该疗程已结束，未写入新日程', icon: 'none' })
    } else if (result.reason === 'unsupported') {
      wx.showToast({ title: '当前设备暂不支持写入日历，请手动设闹钟', icon: 'none' })
    } else {
      wx.showToast({ title: '未写入手机日历', icon: 'none' })
    }
  },

  canManagePlan(id) {
    return this.data.activePlans.concat(this.data.historyPlans).some((p) => p.id === id && p.canManage)
  },

  cancelPlan(id) {
    wx.showModal({
      title: '取消用药计划',
      content: '取消后将停止小程序内未来提醒，历史记录保留。如曾加入手机日历，请同步检查并删除旧日程。',
      confirmText: '取消计划',
      cancelText: '返回',
      confirmColor: '#C4271E',
      success: (res) => {
        if (res.confirm) this.doCancelPlan(id)
      },
    })
  },

  async doCancelPlan(id) {
    const householdId = this.data.householdId
    if (!householdId || this.data.planBusy || this.data.loadState !== 'ready' ||
        !this.canManagePlan(id)) return
    this.setData({ planBusy: true })
    try {
      const { data, error } = await cloud.database.rpc('cancel_plan_atomic', { p_plan_id: id })
      if (error) throw error
      if (data === 'ok') wx.showToast({ title: '计划已取消', icon: 'success' })
      else wx.showToast({ title: RPC_ERRORS[data] || '暂时无法取消计划', icon: 'none' })
    } catch (e) {
      wx.showToast({ title: '同步结果未确认，正在刷新计划', icon: 'none' })
    } finally {
      if (this.data.householdId === householdId) await this.loadAll(householdId)
      this.setData({ planBusy: false })
    }
  },

  openAddSheet() {
    this.setData({ addSheetOpen: true })
    const tabBar = this.getTabBar && this.getTabBar()
    if (tabBar) tabBar.setOverlayHidden(true)
  },

  closeAddSheet() {
    this.setData({ addSheetOpen: false })
    const tabBar = this.getTabBar && this.getTabBar()
    if (tabBar) tabBar.setOverlayHidden(false)
  },

  onShareAppMessage() {
    return buildAppShare()
  },

  onShareTimeline() {
    return buildTimelineShare()
  },
})
