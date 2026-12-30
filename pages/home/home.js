const { cloud } = require('../../utils/cloud')
const { daysUntil, urgencyLevel, effectiveExpiry } = require('../../utils/date')
const { askExpirySubscribe } = require('../../utils/subscribe')
const { itemIllustration } = require('../../utils/constants')
const { addStockQuantity, stockQuantity } = require('../../utils/stock-quantity')
const theme = require('../../utils/theme')
const { triggerCareHaptic } = require('../../utils/care-mode')
const { enableShareMenu, buildAppShare, buildTimelineShare } = require('../../utils/share')

const BOARD_SUB_ASKED_KEY = 'mi_board_sub_asked_v1'
const URGENT_PAGE_SIZE = 12
const PAGE_SIZE = 500
const MAX_BATCHES = 3000
const MAX_ITEMS = 1000
const MAX_DOSES = 500

function stockThreshold(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

Page({
  data: {
    largeText: false,
    careModeAutoDetected: false,
    careBannerDismissed: false,
    brandTop: 0,
    brandRight: 0,
    greeting: '',
    statCards: [
      { filter: 'expired', label: '已过期' },
      { filter: 'soon', label: '需留意' },
      { filter: 'safe', label: '未临期' },
    ],
    authState: 'checking',
    household: null,
    householdLoading: true,
    householdError: '',
    householdErrorTitle: '',
    loginError: '',
    loginLoading: false,
    createName: '',
    joinCode: '',
    familyBusy: false,
    urgentState: 'loading',
    urgentLimited: false,
    urgentRows: [],
    urgentHasMore: false,
    urgentTotalCount: 0,
    stats: { expired: 0, danger: 0, warn: 0, safe: 0 },
    undatedCount: 0,
    missedToday: 0,
    takenToday: 0,
    pendingToday: 0,
    todayDoseTotal: 0,
    medicationSummaryState: 'loading',
    medicationLimited: false,
    restockCount: 0,
    restockState: 'loading',
  },

  onLoad() {
    enableShareMenu()
    const window = wx.getWindowInfo()
    const capsule = wx.getMenuButtonBoundingClientRect()
    this.setData({
      brandTop: capsule.top || window.statusBarHeight || 24,
      brandRight: capsule.left > 0 ? window.windowWidth - capsule.left + 8 : 104,
    })
  },

  onShow() {
    theme.applyPage(this)
    const hour = new Date().getHours()
    const greeting = hour < 6 || hour >= 19 ? "晚上好！" : hour < 11 ? "早上好！" : hour < 14 ? "中午好！" : "下午好！"
    const app = getApp()
    this.setData({
      largeText: app.globalData.largeText,
      careModeAutoDetected: !!app.globalData.careModeAutoDetected,
      greeting,
    })
    const tabBar = this.getTabBar && this.getTabBar()
    if (tabBar) tabBar.sync("home")
    this.restore()
  },

  async restore() {
    const request = (this.restoreRequest || 0) + 1
    this.restoreRequest = request
    const storedUid = getApp().storedUserId
    const keepView = this.data.authState === 'signed-in' && !!this.data.household && !!this.boardUserId && this.boardUserId === storedUid
    if (!keepView) {
      this.boardContext = null
      this.urgentRisks = []
      this.setData({ authState: 'checking', household: null, householdLoading: true, householdError: '' })
    }
    let session
    try {
      const result = await getApp().ensureSession()
      if (result.error) throw result.error
      session = result.data
    } catch (error) {
      if (request === this.restoreRequest) {
        this.boardContext = null
        this.boardUserId = ''
        this.setData({
          authState: 'error',
          householdLoading: false,
          householdErrorTitle: '暂时无法验证登录状态',
          householdError: '请检查网络连接后重试',
        })
      }
      return
    }
    if (request !== this.restoreRequest) return
    const userId = session && session.user && session.user.id
    if (!userId) {
      this.boardContext = null
      this.boardUserId = ''
      this.urgentRisks = []
      this.setData({ authState: 'signed-out', household: null, householdLoading: false, createName: '', joinCode: '' })
      return
    }
    if (this.data.authState !== 'signed-in') this.setData({ authState: 'signed-in' })
    try {
      const { data: mine, error } = await cloud.database
        .from('members')
        .select('id, household_id, households(id, name)')
        .eq('owner_id', userId)
        .is('left_at', null)
        .limit(1)
      if (error) throw error
      if (request !== this.restoreRequest) return
      const row = mine && mine[0]
      if (!row) {
        this.boardContext = null
        this.boardUserId = userId
        this.setData({ household: null, householdLoading: false })
        return
      }
      if (!row.households) throw new Error('家庭记录不可用')
      const sameBoard = keepView && this.boardUserId === userId && this.data.household && String(this.data.household.id) === String(row.household_id)
      const context = { householdId: row.household_id, memberId: row.id }
      this.boardContext = context
      this.boardUserId = userId
      if (!sameBoard) {
        this.setData({
          household: { id: row.household_id, name: row.households.name },
          householdLoading: false,
          urgentState: 'loading',
          urgentLimited: false,
          urgentRows: [],
          medicationSummaryState: 'loading',
          restockCount: 0,
          restockState: 'loading',
        })
      } else if (this.data.household.name !== row.households.name) {
        this.setData({ household: { id: row.household_id, name: row.households.name } })
      }
      this.loadStock(context, sameBoard)
      this.loadTodayDoses(context, sameBoard)
      this.askBoardSubscribeOnce()
    } catch (error) {
      if (request === this.restoreRequest) {
        this.setData({
          householdLoading: false,
          householdErrorTitle: '家庭信息暂时无法加载',
          householdError: '请检查网络连接后重试',
        })
      }
    }
  },

  retryhousehold() { this.restore() },
  retryurgent() {
    if (this.boardContext && this.data.urgentState !== 'loading') this.loadStock(this.boardContext)
  },
  async onwechatlogin() {
    if (this.data.loginLoading) return
    this.setData({ loginLoading: true, loginError: '' })
    try {
      const res = await getApp().loginWithWechat()
      if (res.error || !res.data) throw res.error || new Error('登录失败')
      await this.restore()
    } catch (error) {
      this.setData({ loginError: error.message || '登录失败，请重试' })
    } finally {
      this.setData({ loginLoading: false })
    }
  },

  askBoardSubscribeOnce() {
    try {
      if (wx.getStorageSync(BOARD_SUB_ASKED_KEY)) return
      if (askExpirySubscribe()) wx.setStorageSync(BOARD_SUB_ASKED_KEY, '1')
    } catch (_) {
      // 订阅提示和本地存储故障不影响已载入的家庭。
    }
  },

  async loadStock(context, silent = false) {
    if (!silent) this.setData({ urgentState: 'loading', restockCount: 0, restockState: 'loading' })
    const hid = context.householdId
    const itemQuery = this.loadStockItems(hid).catch(() => null)
    try {
      const stats = { expired: 0, danger: 0, warn: 0, safe: 0 }
      const risks = []
      const quantities = new Map()
      let undatedCount = 0
      let urgentLimited = false
      for (let from = 0; from <= MAX_BATCHES; from += PAGE_SIZE) {
        const to = Math.min(from + PAGE_SIZE - 1, MAX_BATCHES)
        const { data, error } = await cloud.database
          .from('batches')
          .select('id, item_id, expiry_date, opened_at, quantity, unit, items(name, category, pao_days, is_deleted)')
          .eq('household_id', hid)
          .eq('status', 'active')
          .eq('is_deleted', false)
          .order('id', { ascending: true })
          .range(from, to)
        if (this.boardContext !== context) return
        if (error) throw error
        const rows = data || []
        urgentLimited = from + rows.length > MAX_BATCHES
        for (const batch of urgentLimited ? rows.slice(0, MAX_BATCHES - from) : rows) {
          const item = batch.items
          addStockQuantity(quantities, batch)
          if (!item || item.is_deleted) continue
          const expiry = effectiveExpiry(batch.expiry_date, batch.opened_at, item.pao_days)
          if (!expiry) {
            undatedCount++
            continue
          }
          const days = daysUntil(expiry)
          const thresholds = item.category === 'medicine' ? { danger: 7, warn: 90 } : { danger: 3, warn: 7 }
          const level = urgencyLevel(days, thresholds)
          if (level === 'ok') {
            stats.safe++
            continue
          }
          stats[level]++
          risks.push({ batch, item, days, level })
        }
        if (urgentLimited || rows.length < to - from + 1) break
      }
      const priority = { expired: 0, danger: 1, warn: 2 }
      risks.sort((a, b) => priority[a.level] - priority[b.level] || a.days - b.days)
      this.urgentRisks = risks
      const initialRows = this.mapUrgentRows(risks.slice(0, URGENT_PAGE_SIZE))
      this.setData({
        stats,
        undatedCount,
        urgentLimited,
        urgentState: 'ready',
        urgentRows: initialRows,
        urgentTotalCount: risks.length,
        urgentHasMore: risks.length > initialRows.length,
      })
      const items = await itemQuery
      if (this.boardContext !== context) return
      if (!items) {
        this.setData({ restockState: 'error' })
      } else if (urgentLimited || items.length > MAX_ITEMS) {
        this.setData({ restockState: 'limited' })
      } else {
        let restockCount = 0
        let restockState = 'ready'
        for (const item of items) {
          const stock = stockQuantity(quantities, item)
          if (stock.quantity === null) restockState = 'partial'
          else if (stock.quantity <= stockThreshold(item.low_stock_threshold)) restockCount++
        }
        this.setData({ restockCount, restockState })
      }
    } catch (error) {
      if (this.boardContext === context) this.setData({ urgentState: 'error', restockState: 'error' })
    }
  },

  async loadStockItems(hid) {
    const items = []
    for (let from = 0; from <= MAX_ITEMS; from += PAGE_SIZE) {
      const to = Math.min(from + PAGE_SIZE - 1, MAX_ITEMS)
      const { data, error } = await cloud.database
        .from('items')
        .select('id, unit, low_stock_threshold')
        .eq('household_id', hid)
        .eq('is_deleted', false)
        .order('id', { ascending: true })
        .range(from, to)
      if (error) throw error
      const rows = data || []
      items.push(...rows)
      if (rows.length < to - from + 1) break
    }
    return items
  },

  mapUrgentRows(risks) {
    return risks.map(({ batch, item, days, level }) => ({
      id: batch.id,
      itemId: batch.item_id,
      name: item.name,
      illustration: itemIllustration(item.name, item.category),
      daysLabel: days < 0 ? '已过期 ' + Math.abs(days) + ' 天' : days === 0 ? '今天到期' : days + ' 天后到期',
      level,
    }))
  },

  loadmoreurgent() {
    const start = this.data.urgentRows.length
    if (this.data.urgentState !== 'ready' || start >= this.urgentRisks.length) return
    triggerCareHaptic(this.data.largeText, 'light')
    const next = this.mapUrgentRows(this.urgentRisks.slice(start, start + URGENT_PAGE_SIZE))
    const merged = this.data.urgentRows.concat(next)
    this.setData({ urgentRows: merged, urgentHasMore: merged.length < this.urgentRisks.length })
  },

  async loadTodayDoses(context, silent = false) {
    if (!silent) this.setData({ medicationSummaryState: 'loading' })
    try {
      const now = new Date()
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      const { data, error } = await cloud.database
        .from('medication_doses')
        .select('status')
        .eq('household_id', context.householdId)
        .gte('scheduled_at', start.toISOString())
        .lt('scheduled_at', end.toISOString())
        .order('scheduled_at', { ascending: true })
        .limit(MAX_DOSES + 1)
      if (this.boardContext !== context) return
      if (error) throw error
      const rows = data || []
      const doses = rows.slice(0, MAX_DOSES)
      this.setData({
        todayDoseTotal: doses.length,
        takenToday: doses.filter((d) => d.status === 'taken').length,
        missedToday: doses.filter((d) => d.status === 'missed').length,
        pendingToday: doses.filter((d) => d.status === 'pending').length,
        medicationLimited: rows.length > MAX_DOSES,
        medicationSummaryState: 'ready',
      })
    } catch (error) {
      if (this.boardContext === context) this.setData({ medicationSummaryState: 'error' })
    }
  },

  dismisscarebanner() {
    this.setData({ careBannerDismissed: true })
  },

  gomedication() {
    triggerCareHaptic(this.data.largeText, 'medium')
    wx.switchTab({ url: '/pages/medication/medication' })
  },
  goprofile() {
    triggerCareHaptic(this.data.largeText, 'light')
    wx.switchTab({ url: '/pages/profile/profile' })
  },

  goinventory(e) {
    const household = this.data.household
    if (!household) return
    triggerCareHaptic(this.data.largeText, 'medium')
    const app = getApp()
    const intent = { householdId: String(household.id), filter: e.currentTarget.dataset.filter }
    app.globalData.pendingInventoryFilter = intent
    wx.switchTab({
      url: '/pages/inventory/inventory',
      fail: () => {
        if (app.globalData.pendingInventoryFilter === intent) app.globalData.pendingInventoryFilter = null
      },
    })
  },

  godetail(e) {
    const id = e.currentTarget.dataset.id
    if (id) {
      triggerCareHaptic(this.data.largeText, 'light')
      wx.navigateTo({ url: '/pages/item/item?id=' + encodeURIComponent(id) })
    }
  },

  oncreatenameinput(e) { this.setData({ createName: e.detail.value }) },
  onjoincodeinput(e) { this.setData({ joinCode: e.detail.value }) },

  createhousehold() {
    const name = this.data.createName.trim()
    if (!name) {
      wx.showToast({ title: '请填写家庭名称', icon: 'none' })
      return
    }
    return this.saveHousehold('create_household', { p_name: name })
  },

  joinhousehold() {
    const code = this.data.joinCode.trim()
    if (!code) {
      wx.showToast({ title: '请填写邀请码', icon: 'none' })
      return
    }
    return this.saveHousehold('join_household', { p_code: code })
  },

  async saveHousehold(action, args) {
    if (this.data.familyBusy) return
    this.setData({ familyBusy: true })
    try {
      const { data, error } = await cloud.database.rpc(action, args)
      if (error) throw error
      if (data === 'not_found' || data === 'not_signed_in') {
        wx.showToast({ title: data === 'not_found' ? '邀请码不存在' : '请先登录', icon: 'none' })
        return
      }
      if (data === 'invalid_name' || data === 'invite_unavailable') {
        wx.showToast({ title: data === 'invalid_name' ? '请填写 1–40 个字符的家庭名称' : '邀请码暂时无法生成，请重试', icon: 'none' })
        return
      }
      if (data === 'already_joined') wx.showToast({ title: '已加入家庭', icon: 'none' })
      await this.restore()
    } catch (error) {
      wx.showToast({ title: error.message || '操作未完成，请重试', icon: 'none' })
    } finally {
      this.setData({ familyBusy: false })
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
