const { cloud } = require('../../utils/cloud')
const { CATEGORIES, categoryLabel, categoryIllustration, itemIllustration, petIllustration } = require('../../utils/constants')
const { daysUntil, effectiveExpiry, urgencyLevel } = require('../../utils/date')
const { addStockQuantity, stockQuantity } = require('../../utils/stock-quantity')
const theme = require('../../utils/theme')
const { enableShareMenu, buildAppShare, buildTimelineShare } = require('../../utils/share')

const EXPIRY_LABELS = { expired: '过期', soon: '临期', safe: '未临期', urgent: '已过期及临期' }
const CATEGORY_THUMBNAILS = { medicine: 'medicine-bottle', daily: 'shampoo' }
const CATEGORY_OPTIONS = [
  { value: 'all', label: '全部', illustration: '/assets/icons/inventory-grid.svg' },
  ...CATEGORIES.map(({ value, label }) => {
    const product = CATEGORY_THUMBNAILS[value]
    return { value, label, illustration: product ? '/assets/illustrations/v3/products/' + product + '.png' : categoryIllustration(value) }
  }),
]
CATEGORY_OPTIONS.splice(4, 0, { value: 'pet', label: '宠物', illustration: '/assets/icons/inventory-paw.svg' })
const EXPIRY_TABS = [{ key: '', label: '全部' }, ...['expired', 'soon', 'safe'].map((key) => ({ key, label: EXPIRY_LABELS[key] }))]
const STOCK_FILTERS = ['all', 'available', 'low', 'used']
const FILTER_FIELDS = ['categoryIndex', 'locationIndex', 'stockIndex', 'expiryDateIndex', 'createdIndex', 'sortIndex']
const DEFAULT_FILTERS = Object.fromEntries(FILTER_FIELDS.map((key) => [key, 0]))
const RANGE_DAYS = [0, 7, 30, 90]
const VISIBLE_STEP = 24

function expiryStatus(expiry, category) {
  const days = daysUntil(expiry)
  if (days === 9999) return { key: 'undated', label: '无有效期' }
  const level = urgencyLevel(days, category === 'medicine' ? { danger: 7, warn: 90 } : { danger: 3, warn: 7 })
  if (level === 'expired') return { key: 'expired', label: '已过期 ' + -days + ' 天' }
  if (days === 0) return { key: 'soon', label: '今天到期' }
  if (level !== 'ok') return { key: 'soon', label: days + ' 天后到期' }
  return { key: 'safe', label: '剩余 ' + days + ' 天' }
}

async function loadPages(buildQuery, maxRows, pageSize) {
  const rows = []
  for (let from = 0; from <= maxRows; from += pageSize) {
    const end = Math.min(from + pageSize - 1, maxRows)
    const { data, error } = await buildQuery().range(from, end)
    if (error) throw error
    if (!Array.isArray(data)) throw new Error('库存响应不完整，请重试')
    rows.push(...data)
    if (data.length < end - from + 1) break
  }
  return { rows: rows.slice(0, maxRows), limited: rows.length > maxRows }
}

Page({
  data: {
    authState: 'checking',
    largeText: false,
    brandTop: 0,
    brandRight: 0,
    household: null,
    loadError: '',
    errorTitle: '库存暂时无法加载',
    loading: false,
    loginError: '',
    loginLoading: false,
    totalCount: 0,
    resultCount: 0,
    visibleItems: [],
    searchText: '',
    ...DEFAULT_FILTERS,
    categoryOptions: CATEGORY_OPTIONS,
    locationOptions: [{ id: 'all', name: '全部位置' }],
    sortOptions: ['最近添加', '最早到期', '名称', '库存从少到多'],
    stockOptions: ['全部数量', '有库存', '待补货', '已用完'],
    expiryDateOptions: ['不限到期时间', '未来 7 天', '未来 30 天', '未来 90 天'],
    createdOptions: ['不限添加时间', '最近 7 天', '最近 30 天', '最近 90 天'],
    stockFilter: 'all',
    expiryFilter: '',
    statusTabs: EXPIRY_TABS,
    filtersOpen: false,
    filterDraft: DEFAULT_FILTERS,
    filterSummary: '',
    itemsLimited: false,
    batchDataLimited: false,
    quantitiesUnknown: false,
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
    this.setData({ largeText: getApp().globalData.largeText })
    const tabBar = this.getTabBar && this.getTabBar()
    if (tabBar) tabBar.sync('inventory')
    this.restore()
  },

  onReachBottom() {
    const start = this.data.visibleItems.length
    if (this.filteredItems && start < this.filteredItems.length) {
      this.setData({ visibleItems: this.filteredItems.slice(0, start + VISIBLE_STEP) })
    }
  },

  onUnload() {
    this.loadRequest = (this.loadRequest || 0) + 1
    clearTimeout(this.searchTimer)
  },

  async restore() {
    clearTimeout(this.searchTimer)
    const request = (this.loadRequest || 0) + 1
    this.loadRequest = request
    const app = getApp()
    const keepView = this.data.authState === 'ready' && !!this.data.household && !!this.sessionUserId && this.sessionUserId === app.storedUserId
    if (!keepView) this.setData({ authState: 'checking', loadError: '' })
    try {
      const { data: session, error } = await app.ensureSession()
      if (request !== this.loadRequest) return
      if (error) throw error
      const sessionVersion = app.sessionVersion
      const uid = session && session.user && session.user.id
      if (!uid) {
        app.globalData.pendingInventoryFilter = null
        this.clearInventoryData()
        this.sessionUserId = null
        this.setData({ authState: 'signed-out', household: null })
        return
      }
      if (!keepView) this.setData({ authState: 'household-loading' })
      const { data: mine, error: memberError } = await cloud.database
        .from('members')
        .select('household_id, households(name)')
        .eq('owner_id', uid)
        .is('left_at', null)
        .limit(1)
      if (request !== this.loadRequest) return
      if (sessionVersion !== app.sessionVersion) return this.restore()
      if (memberError) throw memberError
      if (!Array.isArray(mine) || (mine[0] && !mine[0].household_id)) throw new Error('家庭信息不完整，请重试')
      const member = mine[0]
      if (!member) {
        app.globalData.pendingInventoryFilter = null
        this.clearInventoryData()
        this.setData({ authState: 'no-household', household: null })
        return
      }
      const hid = member.household_id
      const previous = this.data.household
      const sameContext = previous && String(previous.id) === String(hid) && this.sessionUserId === uid
      const intent = app.globalData.pendingInventoryFilter
      const preferred = intent && String(intent.householdId) === String(hid) ? intent.filter : ''
      this.pendingLocationId = intent && String(intent.householdId) === String(hid) && intent.locationId ? String(intent.locationId) : ''
      if (intent) app.globalData.pendingInventoryFilter = null
      const hasIntent = !!preferred || !!this.pendingLocationId
      const silentRefresh = keepView && sameContext && !hasIntent
      this.sessionUserId = uid
      if (!silentRefresh) {
        this.clearInventoryData(hasIntent || !sameContext, preferred)
        this.setData({ authState: 'ready', household: { id: hid, name: member.households && member.households.name }, loading: true })
      } else if (member.households && member.households.name !== previous.name) {
        this.setData({ household: { id: hid, name: member.households.name } })
      }
      await this.loadItems(hid, request, sessionVersion)
    } catch (error) {
      if (request !== this.loadRequest) return
      this.clearInventoryData(false)
      const schemaUnavailable = error && (error.code === '42703' || /\bleft_at\b/.test(error.message || ''))
      const forbidden = error && ['42501', '403', 'PGRST301', 'NOT_FOUND_OR_FORBIDDEN'].includes(String(error.code || error.status))
      this.setData({
        authState: 'error',
        errorTitle: forbidden ? '当前无法访问家庭库存' : '库存暂时无法加载',
        loadError: schemaUnavailable ? '库存服务版本尚未同步，请稍后重试'
          : forbidden ? '请检查登录状态和家庭访问权限' : '暂时无法读取家庭库存，请检查网络后重试',
      })
    }
  },

  clearInventoryData(resetFilters, preferred) {
    this.allItems = []
    this.filteredItems = []
    const next = {
      totalCount: 0, resultCount: 0, visibleItems: [], statusTabs: EXPIRY_TABS,
      itemsLimited: false, batchDataLimited: false, quantitiesUnknown: false,
      loading: false, filtersOpen: false,
    }
    if (resetFilters !== false) {
      Object.assign(next, DEFAULT_FILTERS, {
        locationOptions: [{ id: 'all', name: '全部位置' }],
        searchText: '',
        stockIndex: preferred === 'low' ? 2 : 0,
        stockFilter: preferred === 'low' ? 'low' : 'all',
        expiryFilter: Object.hasOwn(EXPIRY_LABELS, preferred) ? preferred : '',
        sortIndex: Object.hasOwn(EXPIRY_LABELS, preferred) ? 1 : 0,
        filterSummary: '',
      })
    }
    this.setData(next)
  },

  async loadItems(hid, request, sessionVersion) {
    const [items, batches, locRes] = await Promise.all([
      loadPages(() => cloud.database.from('items')
        .select('id, name, category, unit, brand, spec, barcode, created_at, low_stock_threshold, pao_days')
        .eq('household_id', hid).eq('is_deleted', false)
        .order('created_at', { ascending: false }).order('id', { ascending: false }), 1000, 100),
      loadPages(() => cloud.database.from('batches')
        .select('id, item_id, location_id, expiry_date, opened_at, quantity, unit')
        .eq('household_id', hid).eq('status', 'active').eq('is_deleted', false)
        .order('expiry_date', { ascending: true }).order('id', { ascending: true }), 3000, 500),
      cloud.database.from('locations').select('id, name').eq('household_id', hid).order('name', { ascending: true }),
    ])
    if (request !== this.loadRequest) return
    if (sessionVersion !== getApp().sessionVersion) return this.restore()
    if (locRes.error) throw locRes.error
    if (!Array.isArray(locRes.data)) throw new Error('存放位置信息不完整，请重试')
    const locationOptions = [{ id: 'all', name: '全部位置' }].concat(locRes.data.map((l) => ({ id: String(l.id), name: l.name })))
    const batchesByItem = new Map()
    const totals = new Map()
    for (const batch of batches.rows) {
      const id = String(batch.item_id)
      if (!batchesByItem.has(id)) batchesByItem.set(id, [])
      batchesByItem.get(id).push(batch)
      addStockQuantity(totals, batch)
    }
    this.allItems = items.rows.map((row) => {
      const { quantity, unit } = stockQuantity(totals, row)
      const totalQty = batches.limited ? null : quantity
      const threshold = Number(row.low_stock_threshold)
      const datedBatches = (batchesByItem.get(String(row.id)) || []).map((batch) => {
        const expiry = effectiveExpiry(batch.expiry_date, batch.opened_at, row.pao_days)
        return { expiry, opened: !!batch.opened_at, locationId: String(batch.location_id), status: expiryStatus(expiry, row.category) }
      })
      return {
        ...row, datedBatches, totalQty,
        lowStock: totalQty !== null && totalQty <= (Number.isFinite(threshold) ? threshold : 0),
        pet: !!petIllustration(row.name),
        illu: itemIllustration(row.name, row.category),
        stockText: totalQty === null ? '数量待核对' : totalQty === 0 ? '已用完' : String(totalQty) + (unit ? ' ' + unit : ''),
      }
    })
    const targetLocationId = this.pendingLocationId || ''
    this.pendingLocationId = ''
    const oldLocation = this.data.locationOptions[this.data.locationIndex]
    const resolvedLocationIndex = targetLocationId
      ? Math.max(0, locationOptions.findIndex((l) => l.id === targetLocationId))
      : Math.max(0, locationOptions.findIndex((l) => oldLocation && l.id === oldLocation.id))
    this.applyFilters({
      totalCount: this.allItems.length,
      locationOptions,
      locationIndex: resolvedLocationIndex,
      itemsLimited: items.limited,
      batchDataLimited: batches.limited,
      quantitiesUnknown: this.allItems.some((item) => item.totalQty === null),
      loading: false,
    })
  },

  applyFilters(patch) {
    const filters = { ...this.data, ...patch }
    const term = filters.searchText.trim().toLocaleLowerCase()
    const category = CATEGORY_OPTIONS[filters.categoryIndex] || CATEGORY_OPTIONS[0]
    const location = filters.locationOptions[filters.locationIndex] || filters.locationOptions[0]
    const expiryLimit = RANGE_DAYS[filters.expiryDateIndex]
    const createdLimit = RANGE_DAYS[filters.createdIndex]
    const stockFilter = STOCK_FILTERS[filters.stockIndex]
    const expiryFilter = filters.expiryFilter
    const now = Date.now()
    const counts = { '': 0, expired: 0, soon: 0, safe: 0 }
    const items = []
    for (const item of this.allItems || []) {
      if (term && ![item.name, item.brand, item.spec, item.barcode].some((value) => String(value || '').toLocaleLowerCase().includes(term))) continue
      if (category.value === 'pet' ? !item.pet : category.value !== 'all' && category.label !== categoryLabel(item.category)) continue
      if (stockFilter === 'low' && !item.lowStock || stockFilter === 'used' && item.totalQty !== 0 ||
          stockFilter === 'available' && !(item.totalQty > 0)) continue
      if (createdLimit) {
        const age = now - new Date(item.created_at).getTime()
        if (!Number.isFinite(age) || age < 0 || age > createdLimit * 86400000) continue
      }
      const matched = {}
      let scopedBatch = false
      for (const batch of item.datedBatches) {
        if (location.id !== 'all' && location.id !== batch.locationId) continue
        if (expiryLimit && (!batch.expiry || daysUntil(batch.expiry) < 0 || daysUntil(batch.expiry) > expiryLimit)) continue
        scopedBatch = true
        const key = batch.status.key
        if (key !== 'undated' && (!matched[key] || batch.expiry < matched[key].expiry)) matched[key] = batch
      }
      if ((location.id !== 'all' || expiryLimit) && !scopedBatch) continue
      counts['']++
      for (const key of Object.keys(matched)) counts[key]++
      const earliest = matched.expired || matched.soon || matched.safe
      const batch = expiryFilter === 'urgent' ? matched.expired || matched.soon : expiryFilter ? matched[expiryFilter] : earliest
      if (expiryFilter && !batch) continue
      const status = batch ? batch.status : item.totalQty === 0 ? { key: 'undated', label: '已用完' } : expiryStatus('', item.category)
      items.push({
        id: item.id, name: item.name, spec: item.spec || '', illu: item.illu,
        stockText: item.stockText, totalQty: item.totalQty, lowStock: item.lowStock,
        created_at: item.created_at, earliestExpiry: batch ? batch.expiry : '',
        expiryLabel: status.label, expiryClass: status.key,
        hasBatches: item.datedBatches.length > 0,
        hasUnopened: item.datedBatches.some((batch) => !batch.opened),
      })
    }
    items.sort((a, b) => {
      if (filters.sortIndex === 1) return (a.earliestExpiry || '9999-12-31').localeCompare(b.earliestExpiry || '9999-12-31')
      if (filters.sortIndex === 2) return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN')
      if (filters.sortIndex === 3) return (a.totalQty ?? Infinity) - (b.totalQty ?? Infinity)
      return String(b.created_at || '').localeCompare(String(a.created_at || ''))
    })
    const summary = []
    if (expiryFilter === 'urgent') summary.push(EXPIRY_LABELS.urgent)
    if (location.id !== 'all') summary.push(location.name)
    if (filters.stockIndex) summary.push(filters.stockOptions[filters.stockIndex])
    if (expiryLimit) summary.push(filters.expiryDateOptions[filters.expiryDateIndex])
    if (createdLimit) summary.push(filters.createdOptions[filters.createdIndex])
    if (filters.sortIndex) summary.push(filters.sortOptions[filters.sortIndex])
    this.filteredItems = items
    this.setData({
      ...patch, stockFilter, resultCount: items.length, visibleItems: items.slice(0, VISIBLE_STEP),
      statusTabs: EXPIRY_TABS.map((tab) => ({ ...tab, count: counts[tab.key] })),
      expiredCount: counts.expired,
      soonCount: counts.soon,
      filterSummary: summary.join(' · '),
    })
  },

  onSearchInput(e) {
    clearTimeout(this.searchTimer)
    this.setData({ searchText: e.detail.value })
    this.searchTimer = setTimeout(() => this.applyFilters(), 180)
  },

  submitSearch() {
    clearTimeout(this.searchTimer)
    this.applyFilters()
  },

  clearSearch() {
    clearTimeout(this.searchTimer)
    this.applyFilters({ searchText: '' })
  },

  selectCategory(e) { this.applyFilters({ categoryIndex: Number(e.currentTarget.dataset.index) }) },
  selectStatus(e) {
    const key = e.currentTarget.dataset.key || ''
    this.applyFilters({ expiryFilter: Object.hasOwn(EXPIRY_LABELS, key) ? key : '' })
  },

  toggleFilters() {
    const filterDraft = Object.fromEntries(FILTER_FIELDS.map((key) => [key, this.data[key]]))
    this.setData({ filtersOpen: true, filterDraft })
    const tabBar = this.getTabBar && this.getTabBar()
    if (tabBar) tabBar.setOverlayHidden(true)
  },
  closeFilters() {
    this.setData({ filtersOpen: false })
    const tabBar = this.getTabBar && this.getTabBar()
    if (tabBar) tabBar.setOverlayHidden(false)
  },
  keepFilterOpen() {},
  onDraftChange(e) {
    const key = e.currentTarget.dataset.field
    if (FILTER_FIELDS.includes(key)) this.setData({ ['filterDraft.' + key]: Number(e.detail.value) })
  },
  resetDraft() { this.setData({ filterDraft: DEFAULT_FILTERS }) },
  applyDraft() {
    this.applyFilters(this.data.filterDraft)
    this.closeFilters()
  },
  clearInventoryFilters() {
    clearTimeout(this.searchTimer)
    this.applyFilters({ ...DEFAULT_FILTERS, searchText: '', expiryFilter: '' })
  },

  async onWechatLogin() {
    if (this.data.loginLoading) return
    this.setData({ loginLoading: true, loginError: '' })
    try {
      const res = await getApp().loginWithWechat()
      if (res.error || !res.data) throw res.error || new Error('登录失败')
      await this.restore()
    } catch (error) {
      this.setData({ loginError: error.message || '登录失败' })
    } finally {
      this.setData({ loginLoading: false })
    }
  },

  gohome() { wx.switchTab({ url: '/pages/home/home' }) },
  gofamily() { wx.switchTab({ url: '/pages/profile/profile' }) },
  retryinventoryload() { this.restore() },
  gocreate() { wx.navigateTo({ url: '/pages/item-form/item-form' }) },
  gobarcode() { wx.navigateTo({ url: '/pages/scan/scan' }) },
  golocations() {
    this.closeFilters()
    wx.navigateTo({ url: '/pages/locations/locations' })
  },

  goDetail(e) { this.openItem(e.currentTarget.dataset.id) },
  openItem(id, action) {
    if (!id) return
    wx.navigateTo({ url: '/pages/item/item?id=' + encodeURIComponent(id) + (action ? '&action=' + action : '') })
  },

  itemMenu(e) {
    const item = (this.filteredItems || []).find((row) => String(row.id) === String(e.currentTarget.dataset.id))
    if (!item) return
    const actions = [{ key: 'edit', label: '编辑物品' }, { key: 'add', label: '增加库存' }]
    if (item.hasBatches) actions.push(
      { key: 'use', label: '使用物品 / 标记用完' },
      { key: 'location', label: '调整存放位置' },
    )
    if (item.hasUnopened) actions.splice(3, 0, { key: 'open', label: '标记开封' })
    actions.push({ key: 'trash', label: '移入回收站' })
    wx.showActionSheet({
      itemList: actions.map(({ label }) => label),
      success: ({ tapIndex }) => {
        if (actions[tapIndex]) this.openItem(item.id, actions[tapIndex].key)
      },
    })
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
