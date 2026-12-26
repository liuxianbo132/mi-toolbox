const tabs = [
  { key: 'home', icon: 'home', label: '首页', url: '/pages/home/home' },
  { key: 'inventory', icon: 'box', label: '库存', url: '/pages/inventory/inventory' },
  { key: 'medication', icon: 'pill', label: '用药', url: '/pages/medication/medication' },
  { key: 'profile', icon: 'user', label: '我的', url: '/pages/profile/profile' },
]

const FORCE_SOLID_KEY = 'mi_tabbar_force_solid'

function forcedSolid() {
  try {
    return wx.getStorageSync(FORCE_SOLID_KEY) === '1'
  } catch (error) {
    return false
  }
}

// 同步能力检测：逻辑层带 CSS.supports 的运行时直接判定；拿不到返回 null 走视图层探针。
function cssSupportsBackdrop() {
  try {
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
      return CSS.supports('backdrop-filter', 'blur(2px)') || CSS.supports('-webkit-backdrop-filter', 'blur(2px)')
    }
  } catch (error) {
    // 落到视图层探针
  }
  return null
}

Component({
  // material 只有 blur | solid 两个值，初始 solid：检测未完成前永远保守降级。
  data: { tabs, selected: '', largeText: false, motionOff: false, overlayHidden: false, theme: 'light', material: 'solid', materialReason: 'pending' },
  lifetimes: {
    attached() {
      const pages = getCurrentPages()
      const page = pages[pages.length - 1]
      const tab = page && tabs.find((item) => item.url === '/' + page.route)
      if (tab) this.sync(tab.key)
    },
    ready() {
      this.detectMaterial()
    },
  },
  methods: {
    sync(selected) {
      const app = getApp()
      this.setData({
        selected,
        largeText: app.globalData.largeText,
        theme: typeof app.getTheme === 'function' ? app.getTheme() : 'light',
        overlayHidden: false,
      })
    },
    // 主题切换时只刷新 tab 自身，不重置选中态与浮层状态
    syncTheme(theme) {
      const next = theme === 'dark' ? 'dark' : 'light'
      if (next !== this.data.theme) this.setData({ theme: next })
    },
    syncMotion(motionOff) {
      const next = !!motionOff
      if (next !== this.data.motionOff) this.setData({ motionOff: next })
    },
    setOverlayHidden(overlayHidden) {
      this.setData({ overlayHidden })
    },
    switchpage(e) {
      const tab = tabs[e.currentTarget.dataset.index]
      if (tab && tab.key !== this.data.selected) wx.switchTab({ url: tab.url })
    },
    scanmenu() {
      const pages = getCurrentPages()
      const page = pages[pages.length - 1]
      if (page && typeof page.openAddSheet === 'function') {
        page.openAddSheet()
        return
      }
      wx.showActionSheet({
        itemList: ['手动录入', '拍照识别', '扫码录入'],
        success: ({ tapIndex }) => {
          const urls = [
            '/pages/item-form/item-form?entry=manual',
            '/pages/photo-recognize/photo-recognize',
            '/pages/scan/scan',
          ]
          if (urls[tapIndex]) wx.navigateTo({ url: urls[tapIndex] })
        },
      })
    },
    // 能力检测链：storage 强制开关 > CSS.supports > 视图层探针；任何一步不确定都保持 solid。
    detectMaterial() {
      if (forcedSolid()) {
        this.setData({ material: 'solid', materialReason: 'forced' })
        return
      }
      const supported = cssSupportsBackdrop()
      if (supported !== null) {
        this.applyMaterial(supported, 'css-supports')
        return
      }
      this.probeMaterial()
    },
    // 视图层探针：.tab-probe 的底色被 @supports 翻成白色，说明渲染层支持 backdrop-filter；
    // 查询失败、返回不全或超时都按不支持处理（保守降级成半透明实底）。
    probeMaterial() {
      const finish = (supported, reason) => {
        if (this._probeSettled) return
        this._probeSettled = true
        clearTimeout(this._probeTimer)
        this.applyMaterial(supported, reason)
      }
      clearTimeout(this._probeTimer)
      this._probeSettled = false
      this._probeTimer = setTimeout(() => finish(false, 'probe-timeout'), 800)
      const query = this.createSelectorQuery()
      query.select('.tab-probe').fields({ computedStyle: ['backgroundColor'] }).exec((res) => {
        const style = res && res[0]
        const values = style && typeof style.backgroundColor === 'string' ? (style.backgroundColor.match(/\d+/g) || []) : []
        const supported = values.length >= 3 && values.slice(0, 3).every((v) => Number(v) >= 250)
        finish(supported, values.length ? 'probe' : 'probe-miss')
      })
    },
    applyMaterial(supported, reason) {
      this.setData({ material: supported ? 'blur' : 'solid', materialReason: reason })
    },
    // 降级模拟开关：storage mi_tabbar_force_solid=1 永远走实底；清掉后重新检测（测试注入用）。
    setForcedSolid(on) {
      try {
        if (on) wx.setStorageSync(FORCE_SOLID_KEY, '1')
        else wx.removeStorageSync(FORCE_SOLID_KEY)
      } catch (error) {
        // 存储失败时本次会话仍按参数生效
      }
      this.detectMaterial()
    },
  },
})
