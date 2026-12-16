Component({
  properties: {
    visible: {
      type: Boolean,
      value: false,
    },
    largeText: {
      type: Boolean,
      value: false,
    },
    themeClass: {
      type: String,
      value: 'theme-light',
    },
  },

  methods: {
    noop() {},

    onClose() {
      this.triggerEvent('close')
    },

    // 严格固定顺序：1. 手动录入 → 2. 拍照识别 → 3. 扫码录入
    onManualTap() {
      this.triggerEvent('close')
      wx.navigateTo({ url: '/pages/item-form/item-form?entry=manual' })
    },

    onPhotoTap() {
      this.triggerEvent('close')
      wx.navigateTo({ url: '/pages/photo-recognize/photo-recognize' })
    },

    onScanTap() {
      this.triggerEvent('close')
      wx.navigateTo({ url: '/pages/scan/scan' })
    },
  },
})
