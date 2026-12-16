const { recognizeImagePath } = require('../../utils/vision')
const theme = require('../../utils/theme')

Page({
  data: {
    largeText: false,
    themeClass: 'theme-light',
    cameraReady: true,
    cameraError: '',
    cameraPos: 'back', // back | front
    busy: false,
    statusText: '',
  },

  onLoad() {
    this.setData({ largeText: getApp().globalData.largeText })
  },

  onShow() {
    theme.applyPage(this)
  },

  onUnload() {
    this.unloaded = true
  },

  onCameraError() {
    this.setData({
      cameraReady: false,
      cameraError: '当前设备或模拟器暂无法开启实时预览，可点击下方按钮拍照或从相册选图。',
    })
  },

  onFlipCamera() {
    if (this.data.busy) return
    this.setData({ cameraPos: this.data.cameraPos === 'back' ? 'front' : 'back' })
  },

  onChooseAlbum() {
    if (this.data.busy) return
    this.pickMedia(['album'])
  },

  onShutterTap() {
    if (this.data.busy) return
    if (this.data.cameraReady && typeof wx.createCameraContext === 'function') {
      const ctx = wx.createCameraContext()
      if (ctx && typeof ctx.takePhoto === 'function') {
        this.setData({ busy: true, statusText: '正在拍摄…' })
        ctx.takePhoto({
          quality: 'normal',
          success: (res) => {
            if (this.unloaded) return
            const path = res && res.tempImagePath
            if (path) {
              this.runRecognize(path)
            } else {
              this.setData({ busy: false, statusText: '' })
              this.pickMedia(['camera', 'album'])
            }
          },
          fail: () => {
            if (this.unloaded) return
            this.setData({ busy: false, statusText: '', cameraReady: false })
            this.pickMedia(['camera', 'album'])
          },
        })
        return
      }
    }
    this.pickMedia(['camera', 'album'])
  },

  pickMedia(sourceType) {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType,
      sizeType: ['compressed'],
      success: (res) => {
        if (this.unloaded) return
        const f = res && res.tempFiles && res.tempFiles[0]
        if (f && f.tempFilePath) {
          this.runRecognize(f.tempFilePath)
        }
      },
      fail: () => {
        // 用户取消不提示错误
      },
    })
  },

  async runRecognize(filePath) {
    this.setData({ busy: true, statusText: '正在识别商品包装…' })
    const res = await recognizeImagePath(filePath)
    if (this.unloaded) return
    this.setData({ busy: false, statusText: '' })
    if (res && res.error === '') return
    const app = getApp()
    if (app && app.globalData) {
      app.globalData.pendingRecognizeResult = res || { error: '未识别到信息，请手动填写' }
    }
    wx.redirectTo({
      url: '/pages/item-form/item-form?entry=photo&fromCapture=1',
      fail: () => {
        wx.navigateTo({ url: '/pages/item-form/item-form?entry=photo&fromCapture=1' })
      },
    })
  },
})
