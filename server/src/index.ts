import Fastify from 'fastify'
import jwt from '@fastify/jwt'
import pg from 'pg'
import { required, secret } from './settings.js'

const api = Fastify({ logger: true, disableRequestLogging: true })
const audience = 'mi-toolbox-local'
const upstream = new URL(required('MI_POSTGREST_URL'))
const readiness = required('MI_POSTGREST_READY')
const allowedTables = new Set([
  'households', 'members', 'items', 'batches', 'locations', 'records',
  'allergies', 'drug_allergy_links', 'medication_plans', 'medication_doses',
])
const allowedRpcs = new Set([
  'create_household', 'join_household', 'leave_household', 'remove_member',
  'create_stock_atomic', 'set_stock_deleted', 'purge_stock_deleted',
  'save_med_plan_atomic', 'transition_dose', 'cancel_plan_atomic',
])
const expiresIn = 12 * 60 * 60

await api.register(jwt, {
  secret: secret('MI_JWT_SECRET'),
  sign: { aud: audience, expiresIn },
  verify: { allowedAud: audience },
})

if (process.env.NODE_ENV === 'development' && process.env.MI_ENABLE_DEV_LOGIN === '1') {
  api.post<{ Body: { account: 'a' | 'b' } }>('/auth/development', {
    schema: {
      body: {
        type: 'object', required: ['account'], additionalProperties: false,
        properties: { account: { type: 'string', enum: ['a', 'b'] } },
      },
    },
  }, async (request, reply) => {
    // Only a JSON request from the simulator/local tooling may start a test session.
    if (request.headers.origin || request.headers['content-type']?.split(';')[0] !== 'application/json') {
      return reply.code(403).send({ code: 'LOCAL_REQUEST_REQUIRED', message: '仅允许本地开发工具登录' })
    }
    const account = request.body.account
    const user = { id: `mi-local-${account}`, name: `本地测试成员 ${account.toUpperCase()}` }
    return {
      user,
      accessToken: await reply.jwtSign({ sub: user.id, role: 'authenticated' }),
      expiresAt: Date.now() + expiresIn * 1000,
    }
  })
}

api.get('/health', async (_, reply) => {
  const ready = await fetch(readiness, { redirect: 'error', signal: AbortSignal.timeout(2500) })
    .then(response => response.ok, () => false)
  return reply.code(ready ? 200 : 503).send({ ready })
})

api.route({
  method: ['GET', 'POST', 'PATCH', 'DELETE'],
  url: '/data/*',
  handler: async (request, reply) => {
    const path = request.url.split('?', 1)[0].slice('/data/'.length)
    const isRpc = path.startsWith('rpc/')
    if (!(isRpc ? allowedRpcs.has(path.slice(4)) && request.method === 'POST' : allowedTables.has(path))) {
      return reply.code(404).send({ code: 'UNKNOWN_RESOURCE', message: '接口不存在' })
    }
    const claims = await request.jwtVerify<{ sub?: string; role?: string }>()
    if (!claims.sub || claims.role !== 'authenticated') {
      return reply.code(401).send({ code: 'AUTH_REQUIRED', message: '请重新登录' })
    }
    const target = new URL('/' + path, upstream)
    const queryStart = request.url.indexOf('?')
    if (queryStart !== -1) target.search = request.url.slice(queryStart)
    const headers: Record<string, string> = {
      authorization: request.headers.authorization || '',
      accept: 'application/json',
    }
    if (request.body !== undefined) headers['content-type'] = 'application/json'
    if (!isRpc && request.method !== 'GET') headers.prefer = 'return=representation'
    try {
      const response = await fetch(target, {
        method: request.method, headers, redirect: 'error',
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        signal: AbortSignal.timeout(9000),
      })
      const body = await response.text()
      if (!response.ok) request.log.info({ path, status: response.status }, 'Database request rejected')
      reply.code(response.status).type('application/json')
      return body ? reply.send(body) : reply.send()
    } catch {
      return reply.code(503).send({ code: 'DATABASE_UNAVAILABLE', message: '本地数据库暂时不可用，请重试' })
    }
  },
})

const jobs = new pg.Pool({ connectionString: required('MI_JOB_URL'), max: 1, connectionTimeoutMillis: 3000 })
jobs.on('error', () => api.log.warn('Missed-dose database connection closed'))
let working = false
async function markMissed() {
  if (working) return
  working = true
  try {
    await jobs.query('SELECT mi_local.mark_missed()')
  } catch {
    api.log.warn('Missed-dose job failed and will retry')
  } finally {
    working = false
  }
}
const timer = setInterval(markMissed, 5 * 60 * 1000)
api.addHook('onClose', async () => {
  clearInterval(timer)
  await jobs.end()
})
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => void api.close())
}
await api.listen({ port: Number(process.env.MI_API_PORT || 3000), host: process.env.MI_API_HOST || '127.0.0.1' })
void markMissed()
