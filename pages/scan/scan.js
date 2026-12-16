const { cloud } = require('../../utils/cloud')
const theme = require('../../utils/theme')

Page({
  data: {
    largeText: false,
    themeClass: 'theme-light',
    status: 'idle',
    errorText: '',
    lastCode: '',
    itemId: null,
    itemName: '',
    cameraReady: true,
    flash: 'off', // off | torch
    manualModalOpen: false,
    manualCodeInput: '',
  },

  onLoad() {
    this.setData({ largeText: getApp().globalData.largeText })
    this.prepareSession()
  },

  onShow() {
    theme.applyPage(this)
  },

  onUnload() {
    this.invalidateScan()
  },

  invalidateScan() {
    clearTimeout(this.scanTimer)
    this.scanAttempt = (this.scanAttempt || 0) + 1
    return this.scanAttempt
  },

  async resolveHousehold() {
    const { data: session, error } = await getApp().ensureSession()
    if (error) throw error
    const uid = session && session.user && session.user.id
    if (!uid) return { status: 'signed-out', householdId: null }
    const { data: rows, error: memberError } = await cloud.database
      .from('members')
      .select('household_id')
      .eq('owner_id', uid)
      .is('left_at', null)
      .limit(1)
    if (memberError) throw memberError
    if (!Array.isArray(rows) || (rows[0] && !rows[0].household_id)) throw new Error('家庭信息不完整')
    if (!rows.length) return { status: 'no-household', householdId: null }
    return { status: 'ready', householdId: rows[0].household_id }
  },

  async prepareSession() {
    try {
      const res = await this.resolveHousehold()
      if (res.status === 'ready') {
        this.cachedHouseholdId = res.householdId
      } else {
        this.setData({ status: res.status })
      }
    } catch (e) {
      // 弱网下允许用户点击重试或手动输入条码
    }
  },

  onCameraError() {
    this.setData({ cameraReady: false })
  },

  toggleFlash() {
    if (!this.data.cameraReady) {
      wx.showToast({ title: '当前设备暂不支持手电筒', icon: 'none' })
      return
    }
    this.setData({ flash: this.data.flash === 'torch' ? 'off' : 'torch' })
  },

  // 原生 <camera mode="scanCode"> 自动识别到条码回调
  async onCameraScanCode(e) {
    if (this.data.status === 'searching' || this.data.status === 'found' || this.data.status === 'not-found' || this.data.manualModalOpen) return
    const code = e && e.detail && e.detail.result
    if (!code) return
    const attempt = this.invalidateScan()
    try {
      let hid = this.cachedHouseholdId
      if (!hid) {
        const res = await this.resolveHousehold()
        if (attempt !== this.scanAttempt) return
        if (res.status !== 'ready') {
          this.setData({ status: res.status })
          return
        }
        hid = res.householdId
        this.cachedHouseholdId = hid
      }
      this.handleCode(code, hid, attempt)
    } catch (error) {
      if (attempt !== this.scanAttempt) return
      this.setData({ status: 'error', errorText: '无法开始扫码，请检查网络后重试' })
    }
  },

  // 兜底调用 wx.scanCode（模拟器或无内嵌相机权限时）
  async startScan() {
    const attempt = this.invalidateScan()
    this.setData({ status: 'checking', errorText: '', lastCode: '', itemId: null, itemName: '' })
    try {
      const res = await this.resolveHousehold()
      if (attempt !== this.scanAttempt) return
      if (res.status !== 'ready') {
        this.setData({ status: res.status })
        return
      }
      const householdId = res.householdId
      this.cachedHouseholdId = householdId
      this.setData({ status: 'scanning' })
      this.scanTimer = setTimeout(() => {
        if (attempt === this.scanAttempt) this.setData({ status: 'waiting' })
      }, 10000)
      wx.scanCode({
        scanType: ['barCode'],
        success: (scanRes) => {
          if (attempt !== this.scanAttempt) return
          clearTimeout(this.scanTimer)
          this.handleCode(scanRes && scanRes.result, householdId, attempt)
        },
        fail: (err) => {
          if (attempt !== this.scanAttempt) return
          clearTimeout(this.scanTimer)
          this.handleScanFail(err)
        },
      })
    } catch (error) {
      if (attempt !== this.scanAttempt) return
      clearTimeout(this.scanTimer)
      this.setData({ status: 'error', errorText: '无法开始扫码，请检查网络后重试' })
    }
  },

  // 手动输入条码弹层
  noop() {},

  openCodeInput() {
    this.setData({ manualModalOpen: true, manualCodeInput: this.data.lastCode || '' })
  },

  closeCodeInput() {
    this.setData({ manualModalOpen: false })
  },

  onManualCodeInput(e) {
    this.setData({ manualCodeInput: e.detail.value })
  },

  async submitManualCode() {
    const code = String(this.data.manualCodeInput || '').trim()
    if (!code) {
      wx.showToast({ title: '请输入商品条码', icon: 'none' })
      return
    }
    this.setData({ manualModalOpen: false })
    const attempt = this.invalidateScan()
    try {
      let hid = this.cachedHouseholdId
      if (!hid) {
        const res = await this.resolveHousehold()
        if (attempt !== this.scanAttempt) return
        if (res.status !== 'ready') {
          this.setData({ status: res.status })
          return
        }
        hid = res.householdId
        this.cachedHouseholdId = hid
      }
      this.handleCode(code, hid, attempt)
    } catch (e) {
      if (attempt !== this.scanAttempt) return
      this.setData({ status: 'error', errorText: '无法查询条码，请检查网络后重试' })
    }
  },

  resetScan() {
    this.invalidateScan()
    this.setData({ status: 'idle', errorText: '', lastCode: '', itemId: null, itemName: '' })
  },

  async handleCode(code, householdId, attempt) {
    const value = String(code || '').trim()
    if (!value) {
      this.setData({ status: 'error', errorText: '未识别到条码，请重扫或手动录入' })
      return
    }
    this.setData({ status: 'searching', lastCode: value })
    try {
      const { data, error } = await cloud.database
        .from('items')
        .select('id, name')
        .eq('household_id', householdId)
        .eq('barcode', value)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1)
      if (attempt !== this.scanAttempt) return
      if (error || !Array.isArray(data)) throw error || new Error('条码查询响应不完整')
      const hit = data[0]
      this.setData(hit
        ? { status: 'found', itemId: hit.id, itemName: hit.name || '库存物品' }
        : { status: 'not-found' })
    } catch (error) {
      if (attempt !== this.scanAttempt) return
      this.setData({ status: 'error', errorText: '无法查询条码，新增前请先在库存搜索此条码' })
    }
  },

  handleScanFail(err) {
    const message = (err && err.errMsg) || ''
    if (/cancel/i.test(message)) {
      this.invalidateScan()
      this.setData({ status: 'idle', lastCode: '' })
      return
    }
    this.setData({
      status: 'error',
      errorText: /auth|permission|denied/i.test(message)
        ? '相机权限不可用。可在微信设置中授权，或继续手动录入'
        : '扫码未完成，请重试或手动录入',
    })
  },

  formUrl(code) {
    return '/pages/item-form/item-form' + (code ? '?barcode=' + encodeURIComponent(code) : '')
  },

  goManual() {
    this.redirect(this.formUrl(this.data.lastCode))
  },

  openFoundItem(e) {
    if (this.data.status !== 'found' || !this.data.itemId) return
    const action = e.currentTarget.dataset.action === 'add' ? '&action=add' : ''
    this.redirect('/pages/item/item?id=' + encodeURIComponent(this.data.itemId) + action)
  },

  redirect(url) {
    this.invalidateScan()
    wx.redirectTo({
      url,
      fail: () => this.setData({ status: 'error', errorText: '无法打开录入页面，请返回库存重试' }),
    })
  },

  goBack() {
    this.invalidateScan()
    wx.navigateBack({
      fail: () => wx.switchTab({ url: '/pages/inventory/inventory' }),
    })
  },
})
