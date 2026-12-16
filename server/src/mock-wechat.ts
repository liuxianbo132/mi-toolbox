import Fastify from 'fastify'
import { setTimeout as wait } from 'node:timers/promises'
import { staging, stagingAppId, syntheticOpenId } from './staging-auth.js'

if (!staging) throw new Error('Mock WeChat requires staging-local')
const app = Fastify()
const spent = new Map<string, number>()
const sentMessages: Array<{ touser: string; template_id: string; page?: string; data: unknown; sentAt: number }> = []
let tokenSeq = 0
let currentToken = ''
const ttl = 30_000

app.get<{ Querystring: { appid?: string; js_code?: string; grant_type?: string } }>('/sns/jscode2session', async ({ query }) => {
  if (query.appid !== stagingAppId || query.grant_type !== 'authorization_code') return { errcode: 40013 }
  const code = typeof query.js_code === 'string' ? query.js_code : ''
  const fixture = /^(a|b|unknown|limit|slow)\.(\d{13})\.[a-f0-9-]{36}$/.exec(code)
  if (!fixture) return { errcode: 40029 }
  const now = Date.now()
  const issued = Number(fixture[2])
  if (issued > now + 1000 || now - issued >= ttl) return { errcode: 40029 }
  for (const [used, expires] of spent) {
    if (expires <= now) spent.delete(used)
    else break
  }
  if (spent.has(code)) return { errcode: 40163 }
  if (fixture[1] === 'limit' || spent.size >= 128) return { errcode: 45011 }
  spent.set(code, now + ttl)
  if (fixture[1] === 'slow') await wait(1500)
  return { openid: syntheticOpenId(fixture[1]) }
})

app.post<{ Body: { grant_type?: string; appid?: string; secret?: string } }>('/cgi-bin/stable_token', async ({ body }) => {
  if (body?.grant_type !== 'client_credential' || !body?.appid || !body?.secret) {
    return { errcode: 40013, errmsg: 'invalid appid or secret' }
  }
  currentToken = `mock-stable-token-${++tokenSeq}`
  return { access_token: currentToken, expires_in: 7200 }
})

app.post<{
  Querystring: { access_token?: string }
  Body: { touser?: string; template_id?: string; page?: string; data?: unknown }
}>('/cgi-bin/message/subscribe/send', async ({ query, body }) => {
  if (!currentToken || query.access_token !== currentToken) {
    return { errcode: 40001, errmsg: 'invalid credential' }
  }
  if (!body?.touser || !body?.template_id || !body?.data) {
    return { errcode: 47003, errmsg: 'argument invalid' }
  }
  sentMessages.push({
    touser: body.touser,
    template_id: body.template_id,
    page: body.page,
    data: body.data,
    sentAt: Date.now(),
  })
  return { errcode: 0, errmsg: 'ok' }
})

app.get('/_mock/sent', async () => ({ items: sentMessages }))
await app.listen({ host: '0.0.0.0', port: 3010 })
