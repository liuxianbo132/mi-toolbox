const tabs = [
  { key: 'home', icon: 'home', label: '首页', url: '/pages/home/home' },
  { key: 'inventory', icon: 'box', label: '库存', url: '/pages/inventory/inventory' },
  { key: 'medication', icon: 'pill', label: '用药', url: '/pages/medication/medication' },
  { key: 'profile', icon: 'user', label: '我的', url: '/pages/profile/profile' },
]

Component({
  data: { tabs, selected: '', largeText: false, overlayHidden: false },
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
      this.setData({ selected, largeText: getApp().globalData.largeText, overlayHidden: false })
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
