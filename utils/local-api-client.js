const { createLocalAuth } = require('./local-auth')

function createLocalClient(wx, baseUrl, staging = false) {
  function request(method, path, data, token) {
    if (!baseUrl) return Promise.resolve({ data: null, error: { message: '请在微信开发者工具中打开本地开发项目' } })
    const header = token ? { Authorization: 'Bearer ' + token } : {}
    if (data !== undefined) header['content-type'] = 'application/json'
    // wx.request 无 body 时仍默认带 application/json，本地 Fastify 会以
    // FST_ERR_CTP_EMPTY_JSON_BODY 拒绝空体 DELETE；补空对象体对齐请求契约。
    if (method === 'DELETE' && data === undefined) data = {}
    return new Promise(resolve => wx.request({
      method, url: baseUrl + path, data, header, timeout: 12000,
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ data: res.data === '' ? null : res.data, error: null })
        } else {
          const body = res.data && typeof res.data === 'object' ? res.data : {}
          resolve({ data: null, error: { ...body, status: res.statusCode, message: body.message || '请求失败，请稍后重试' } })
        }
      },
      fail() {
        resolve({ data: null, error: { code: 'LOCAL_API_UNAVAILABLE', message: '暂时连不上服务，请检查网络后重试' } })
      },
    }))
  }
  const auth = typeof staging === 'function' ? staging(wx, request) : createLocalAuth(wx, request, staging, baseUrl)
  async function privilegedRequest(method, path, data) {
    const token = auth.accessToken()
    if (!token) {
      await auth.getSession()
      return { data: null, error: { status: 401, code: 'AUTH_REQUIRED', message: '请重新登录' } }
    }
    const response = await request(method, path, data, token)
    if (auth.accessToken() !== token) {
      return { data: null, error: { code: 'SESSION_CHANGED', message: '登录状态已变化，请刷新' } }
    }
    if (response.error && response.error.status === 401) await auth.signOut()
    return response
  }

  function from(table) {
    let method = 'GET'
    let body
    let fields = '*'
    const filters = []
    const orders = []
    let offset = 0
    let limit
    const filter = (name, op, value) => {
      filters.push([name, op + '.' + value])
      return builder
    }
    const builder = {
      select(value = '*') { fields = value.replace(/\s/g, ''); return builder },
      eq(name, value) { return filter(name, 'eq', value) },
      is(name, value) { return filter(name, 'is', value) },
      in(name, values) {
        const quoted = values.map(value => '"' + String(value).replace(/["\\]/g, '\\$&') + '"')
        return filter(name, 'in', '(' + quoted.join(',') + ')')
      },
      gte(name, value) { return filter(name, 'gte', value) },
      lt(name, value) { return filter(name, 'lt', value) },
      order(name, options = {}) { orders.push(name + (options.ascending === false ? '.desc' : '.asc')); return builder },
      limit(value) { limit = value; return builder },
      range(first, last) { offset = first; limit = last - first + 1; return builder },
      insert(value) { method = 'POST'; body = value; return builder },
      update(value) { method = 'PATCH'; body = value; return builder },
      delete() { method = 'DELETE'; return builder },
      then(resolve, reject) {
        const query = [['select', fields], ...filters]
        if (orders.length) query.push(['order', orders.join(',')])
        if (offset) query.push(['offset', offset])
        if (limit !== undefined) query.push(['limit', limit])
        const search = query.map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value)).join('&')
        return privilegedRequest(method, '/data/' + encodeURIComponent(table) + '?' + search, body).then(resolve, reject)
      },
    }
    return builder
  }

  return {
    auth,
    visionEnabled: true,
    photos: {
      read: id => privilegedRequest('GET', '/photos/' + encodeURIComponent(id)),
      save: (id, image) => privilegedRequest('PUT', '/photos/' + encodeURIComponent(id), { image }),
    },
    vision: {
      status: () => privilegedRequest('GET', '/vision/status'),
      recognize: (image, options) => privilegedRequest('POST', '/vision/recognize', Object.assign({ image }, options || {})),
    },
    reminders: {
      medicationStatus: () => privilegedRequest('GET', '/reminders/medication/status'),
      recordMedicationSubscribe: templateId => privilegedRequest('POST', '/reminders/medication/subscribe', { templateId }),
    },
    database: {
      from,
      rpc: (name, args) => privilegedRequest('POST', '/data/rpc/' + encodeURIComponent(name), args || {}),
    },
    llm: { chat: { completions: {
      create() { throw new Error('请使用服务端识图接口 /vision/recognize') },
    } } },
  }
}

module.exports = { createLocalClient }
