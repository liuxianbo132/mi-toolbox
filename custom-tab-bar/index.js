const tabs = [
  { key: 'home', icon: 'home', label: '首页', url: '/pages/home/home' },
  { key: 'inventory', icon: 'box', label: '库存', url: '/pages/inventory/inventory' },
  { key: 'medication', icon: 'pill', label: '用药', url: '/pages/medication/medication' },
  { key: 'profile', icon: 'user', label: '我的', url: '/pages/profile/profile' },
]

Component({
  data: { tabs, selected: '', largeText: false, overlayHidden: false, theme: 'light' },
  lifetimes: {
    attached() {
      const pages = getCurrentPages()
      const page = pages[pages.length - 1]
      const tab = page && tabs.find((item) => item.url === '/' + page.route)
      if (tab) this.sync(tab.key)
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
    setOverlayHidden(overlayHidden) {
      this.setData({ overlayHidden })
    },
    switchpage(e) {
      const tab = tabs[e.currentTarget.dataset.index]
      if (tab && tab.key !== this.data.selected) wx.switchTab({ url: tab.url })
    },
    scanmenu() {
      wx.showActionSheet({
        itemList: ['扫描条码', '手动录入或拍照识别'],
        success: ({ tapIndex }) => {
          wx.navigateTo({ url: tapIndex === 0 ? '/pages/scan/scan' : '/pages/item-form/item-form' })
        },
      })
    },
  },
})
