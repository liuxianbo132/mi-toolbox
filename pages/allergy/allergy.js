const { cloud } = require('../../utils/cloud')
const { allergiesAccess } = require('../../utils/data-access')
const { isMissingAllergyCategory } = require('../../utils/allergy')
const theme = require('../../utils/theme')
const CATEGORIES = [
  { value: 'drug', label: '药物' },
  { value: 'food', label: '食物' },
  { value: 'other', label: '其他' },
]

// 过敏档案（m2-brief #6）：本人可增删自己的过敏原；owner 可代管家庭成员（member_id 关联）
Page({
  data: {
    largeText: false,
    authState: 'checking',
    loadState: 'loading',
    loadError: '',
    loginLoading: false,
    loginError: '',
    householdId: null,
    memberId: null,
    memberName: '',
    allergens: [],
    categories: CATEGORIES,
    categoryIndex: -1,
    categoryFilter: 'all',
    visibleAllergens: [],
    categoryReady: false,
    newAllergen: '',
    editingId: null,
    editName: '',
    saving: false,
  },

  onLoad(options = {}) {
    this.setData({ largeText: getApp().globalData.largeText })
    this.requestedMemberId = options.member_id || null
    this.restore()
  },

  onShow() {
    theme.applyPage(this)
  },

  async restore() {
    if (this.restoring) return
    this.restoring = true
    this.setData({ authState: 'checking' })
    try {
      const { data: session, error } = await getApp().ensureSession()
      if (error) throw error
      if (!session) {
        this.setData({ authState: 'signed-out' })
        return
      }
      await this.loadContext(session.user && session.user.id)
    } catch (e) {
      this.setData({ authState: 'error', loadError: '成员档案暂时无法加载，请重试。' })
    } finally {
      this.restoring = false
    }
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

  async loadContext(uid) {
    if (!uid) {
      this.setData({ authState: 'signed-out' })
      return
    }
    const { data: mine, error } = await cloud.database
      .from('members')
      .select('id, household_id, role, nickname')
      .eq('owner_id', uid)
      .is('left_at', null)
      .limit(1)
    if (error) throw error
    const me = mine && mine[0]
    if (!me) {
      this.setData({ authState: 'no-household' })
      return
    }
    const isOwner = me.role === 'owner'
    const isSelf = !this.requestedMemberId || String(this.requestedMemberId) === String(me.id)
    if (!isSelf && !isOwner) {
      this.setData({ authState: 'forbidden' })
      return
    }
    let target = me
    if (!isSelf) {
      const { data, error: targetError } = await cloud.database
        .from('members').select('id, nickname')
        .eq('household_id', me.household_id).eq('id', this.requestedMemberId).is('left_at', null).limit(1)
      if (targetError) throw targetError
      target = data && data[0]
      if (!target) {
        this.setData({ authState: 'forbidden' })
        return
      }
    }
    this.setData({
      authState: 'ready',
      householdId: me.household_id,
      memberId: target.id,
      memberName: target.nickname || (isSelf ? '我' : '成员'),
    })
    await this.loadAllergens()
  },

  async loadAllergens() {
    this.setData({ loadState: 'loading', loadError: '' })
    try {
      const read = (columns) => cloud.database
        .from('allergies').select(columns)
        .eq('household_id', this.data.householdId)
        .eq('member_id', this.data.memberId)
        .order('created_at', { ascending: true })
      let result = await read('id, allergen, category')
      const categoryReady = !result.error
      if (isMissingAllergyCategory(result.error)) {
        result = await read('id, allergen')
      }
      if (result.error || !Array.isArray(result.data)) throw result.error || new Error('Missing allergens')
      const allergens = result.data.map((row) => {
        const category = CATEGORIES.find((option) => option.value === row.category)
        return { ...row, categoryLabel: category ? category.label : '待分类' }
      })
      this.setData({ allergens, categoryReady, loadState: 'ready' }, () => this.applyCategoryFilter())
    } catch (e) {
      this.setData({ loadState: 'error', loadError: '过敏原记录暂时无法加载，请重试。' })
    }
  },

  onNewInput(e) {
    this.setData({ newAllergen: e.detail.value })
  },

  editAllergen(e) {
    if (this.data.saving || this.data.loadState !== 'ready') return
    const row = this.data.allergens.find(a => a.id === e.currentTarget.dataset.id)
    if (row) this.setData({ editingId: row.id, editName: row.allergen })
  },
  onEditInput(e) {
    this.setData({ editName: e.detail.value })
  },
  cancelEdit() {
    this.setData({ editingId: null, editName: '' })
  },
  async saveEdit() {
    const { editingId, editName, allergens, saving, loadState } = this.data
    if (saving || loadState !== 'ready' || !allergens.some(a => a.id === editingId)) return
    const name = editName.trim()
    if (!name || name.length > 20 || allergens.some(a => a.id !== editingId && a.allergen.trim() === name)) {
      wx.showToast({ title: '请输入未重复的过敏原名称', icon: 'none' })
      return
    }
    this.setData({ saving: true })
    try {
      const result = await allergiesAccess.update(editingId, { allergen: name })
      if (result.error || !result.data) throw new Error()
      this.cancelEdit()
    } catch (_) {
      wx.showToast({ title: '名称保存结果暂未确认，请核对记录', icon: 'none' })
    } finally {
      await this.loadAllergens()
      this.setData({ saving: false })
    }
  },

  onCategoryChange(e) {
    this.setData({ categoryIndex: Number(e.detail.value) })
  },

  onCategoryFilter(e) {
    this.cancelEdit()
    this.setData({ categoryFilter: e.currentTarget.dataset.category }, () => this.applyCategoryFilter())
  },

  applyCategoryFilter() {
    const { allergens, categoryFilter } = this.data
    this.setData({
      visibleAllergens: categoryFilter === 'all' ? allergens : allergens.filter((row) => row.category === categoryFilter),
    })
  },

  async classifyAllergen(e) {
    const { id } = e.currentTarget.dataset
    const category = CATEGORIES[Number(e.detail.value)]
    if (!category || !this.data.categoryReady || this.data.saving || this.data.loadState !== 'ready' ||
        !this.data.allergens.some((row) => row.id === id)) return
    this.setData({ saving: true })
    try {
      const result = await allergiesAccess.update(id, { category: category.value })
      if (result.error || !result.data) throw result.error || new Error('Missing updated allergen')
    } catch (error) {
      wx.showToast({ title: '分类保存结果暂未确认', icon: 'none' })
    } finally {
      await this.loadAllergens()
      this.setData({ saving: false })
    }
  },

  async addAllergen() {
    if (this.data.saving || this.data.loadState !== 'ready') return
    const category = CATEGORIES[this.data.categoryIndex]
    if (this.data.categoryReady && !category) {
      wx.showToast({ title: '请选择过敏原分类', icon: 'none' })
      return
    }
    const v = (this.data.newAllergen || '').trim()
    if (!v) {
      wx.showToast({ title: '请输入过敏原', icon: 'none' })
      return
    }
    const dup = this.data.allergens.some(function (a) {
      return a.allergen.trim() === v
    })
    if (dup) {
      wx.showToast({ title: '该过敏原已登记', icon: 'none' })
      return
    }
    this.setData({ saving: true })
    try {
      const res = await allergiesAccess.create({
        member_id: this.data.memberId,
        household_id: this.data.householdId,
        allergen: v,
        category: this.data.categoryReady ? category.value : undefined,
      })
      if (res.error || !res.data) throw res.error || new Error('Missing saved allergen')
      this.setData({ newAllergen: '', categoryIndex: -1, categoryFilter: 'all' })
    } catch (e) {
      wx.showToast({ title: '保存结果暂未确认，正在刷新记录', icon: 'none' })
    } finally {
      await this.loadAllergens()
      this.setData({ saving: false })
    }
  },

  removeAllergen(e) {
    if (this.data.saving || this.data.loadState !== 'ready') return
    const id = e.currentTarget.dataset.id
    const allergen = e.currentTarget.dataset.allergen || ''
    const that = this
    wx.showModal({
      title: '删除过敏原',
      content: '确认删除「' + allergen + '」？',
      confirmColor: '#C4271E',
      success(res) {
        if (res.confirm) that.doRemove(id)
      },
    })
  },

  async doRemove(id) {
    if (!id || this.data.saving || this.data.loadState !== 'ready' ||
        !this.data.allergens.some((a) => a.id === id)) return
    this.setData({ saving: true })
    try {
      const res = await allergiesAccess.remove(id)
      if (res.error || !res.data) throw res.error || new Error('Missing deleted allergen')
      wx.showToast({ title: '已移除', icon: 'success' })
    } catch (e) {
      wx.showToast({ title: '移除结果暂未确认，正在刷新记录', icon: 'none' })
    } finally {
      await this.loadAllergens()
      this.setData({ saving: false })
    }
  },
})
