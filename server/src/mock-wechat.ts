import Fastify from 'fastify'
import { setTimeout as wait } from 'node:timers/promises'
import { staging, stagingAppId, syntheticOpenId } from './staging-auth.js'

if (!staging) throw new Error('Mock WeChat requires staging-local')
const app = Fastify()
const spent = new Map<string, number>()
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
await app.listen({ host: '0.0.0.0', port: 3010 })
