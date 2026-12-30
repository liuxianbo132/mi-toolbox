const SHARE_TITLE = '小咪掌家记｜家里过期提醒与用药记录'
const SHARE_PATH = '/pages/home/home'
const SHARE_IMAGE = '/assets/illustrations/v3/mascot/home-welcome-wave.png'

function enableShareMenu() {
  if (typeof wx !== 'undefined' && typeof wx.showShareMenu === 'function') {
    wx.showShareMenu({
      withShareTicket: false,
      menus: ['shareAppMessage', 'shareTimeline'],
    })
  }
}

function buildAppShare() {
  return {
    title: SHARE_TITLE,
    path: SHARE_PATH,
    imageUrl: SHARE_IMAGE,
  }
}

function buildTimelineShare() {
  return {
    title: SHARE_TITLE,
    query: '',
  }
}

module.exports = {
  enableShareMenu,
  buildAppShare,
  buildTimelineShare,
}
