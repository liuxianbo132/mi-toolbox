Component({
  properties: {
    busy: Boolean,
    error: String,
    largeText: Boolean,
  },
  data: { privacyName: '' },
  lifetimes: {
    attached() {
      if (typeof wx.getPrivacySetting !== 'function' || typeof wx.openPrivacyContract !== 'function') return
      wx.getPrivacySetting({
        success: ({ privacyContractName }) => this.setData({ privacyName: privacyContractName || '' }),
      })
    },
  },
  methods: {
    login() { if (!this.data.busy) this.triggerEvent('login') },
    openPrivacy() {
      wx.openPrivacyContract({
        fail: () => wx.showToast({ title: '隐私保护指引暂时无法打开', icon: 'none' }),
      })
    },
  },
})
