import { registerPhotos } from './photos.js'
import { readVisionDailyQuota, registerVision } from './vision.js'
import { readVoiceConfig, registerVoice } from './voice.js'
import { createHash, randomUUID } from 'node:crypto'
import type { FastifyRequest } from 'fastify'
import Fastify from 'fastify'
import jwt from '@fastify/jwt'
import pg from 'pg'
import { required, secret } from './settings.js'
import { registerStagingAuth, staging } from './staging-auth.js'

import { readWechatConfig, exchangeWechatCode } from './wechat-auth.mjs'
import { bindIdentity } from './wechat-identity.mjs'
import {
  createMedicationReminderService,
  readMedicationReminderConfig,
  registerMedicationReminders,
  saveEncryptedOpenId,
} from './medication-reminder.js'

const api = Fastify({
  trustProxy: ['127.0.0.1', '::1'],
  logger: { redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'] },
  disableRequestLogging: true,
})
const wechat = readWechatConfig(process.env)
const reminderConfig = readMedicationReminderConfig(process.env)
const visionDailyQuota = readVisionDailyQuota(process.env)
const voiceConfig = readVoiceConfig(process.env)
if (staging && (wechat || process.env.NODE_ENV === 'production')) throw new Error('Incompatible staging profile')
const audience = staging ? 'mi-toolbox-staging-local' : 'mi-toolbox-local'
const issuer = 'urn:mi-toolbox:staging-local'
const upstream = new URL(required('MI_POSTGREST_URL'))
const readiness = required('MI_POSTGREST_READY')
const allowedTables = new Set([
  'households', 'members', 'items', 'batches', 'locations', 'records',
  'allergies', 'drug_allergy_links', 'medication_plans', 'medication_doses',
])
const allowedRpcs = new Set([
  'create_household', 'join_household', 'leave_household', 'remove_member',
  'create_stock_atomic', 'create_stock_batches_atomic', 'set_stock_deleted', 'purge_stock_deleted',
  'save_med_plan_atomic', 'transition_dose', 'cancel_plan_atomic',
])
const expiresIn = 12 * 60 * 60

const quotas = new Map<string, number>()
const windowTimer = setInterval(() => quotas.clear(), 60000)
windowTimer.unref()
api.addHook('onRequest', async (req, reply) => {
  reply.header('Cache-Control', 'no-store')
  const group = req.url.startsWith('/auth/') ? 'login'
    : req.url.startsWith('/vision/') ? 'vision'
      : req.url.startsWith('/photos/') && req.method === 'PUT' ? 'upload' : 'rest'
  const key = group + ':' + req.ip
  const used = (quotas.get(key) || 0) + 1
  quotas.set(key, used)
  const limit = group === 'rest' ? 1200 : group === 'vision' ? 20 : 30
  if (used > limit) {
    return reply.code(429).header('Retry-After', '60').send({ code: 'RATE_LIMITED', message: '操作过于频繁，请稍后重试' })
  }
})
api.setErrorHandler((err, _req, reply) => {
  const status = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' &&
    err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500
  return reply.code(status).send({ code: status === 401 ? 'AUTH_REQUIRED' : 'REQUEST_FAILED' })
})

await api.register(jwt, {
  secret: secret('MI_JWT_SECRET'),
  sign: { aud: audience, expiresIn, ...(staging ? { iss: issuer } : {}) },
  verify: {
    allowedAud: audience,
    algorithms: ['HS256'], requiredClaims: ['sub', 'iat', 'exp', 'role'],
    ...(staging ? { allowedIss: issuer } : {}),
  },
})

if (staging) registerStagingAuth(api, expiresIn)

if (!staging && process.env.NODE_ENV === 'development' && process.env.MI_ENABLE_DEV_LOGIN === '1') {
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

if (wechat) {
  const identities = new pg.Pool({
    connectionString: wechat.databaseUrl, max: 4, connectionTimeoutMillis: 3000, statement_timeout: 3000,
  })
  identities.on('error', () => api.log.warn('WeChat identity database connection closed'))
  try {
    if (wechat.autoRegister) {
      await identities.query('SELECT 1 FROM mi_stage.bind_or_register_wechat_identity(NULL, NULL, NULL)')
    } else {
      await identities.query('SELECT 1 FROM mi_stage.bind_wechat_identity(NULL, NULL)')
    }
  } catch {
    await identities.end()
    throw new Error('WeChat identity database unavailable')
  }
  api.addHook('onClose', () => identities.end())
  api.post<{ Body: { code?: unknown } | null }>('/auth/wechat', {
    bodyLimit: 1024,
    errorHandler(error, _request, reply) {
      const status = typeof error.statusCode === 'number' && error.statusCode < 500 ? error.statusCode : 503
      return reply.code(status).send({ code: status === 503 ? 'LOGIN_UNAVAILABLE' : 'INVALID_REQUEST' })
    },
  }, async (request, reply) => {
    const exchange = await exchangeWechatCode(wechat, request.body?.code)
    if (exchange.status !== 200) {
      return reply.code(exchange.status).send({ code: exchange.code, message: '微信登录失败，请重试' })
    }
    try {
      const user = await bindIdentity(identities, wechat, exchange.openid)
      if (!user) return reply.code(403).send({ code: 'IDENTITY_NOT_ALLOWED', message: '微信身份未获授权' })
      if (reminderConfig.enabled && reminderConfig.openidKey) {
        try {
          await saveEncryptedOpenId(sessions, user.id, exchange.openid, reminderConfig.openidKey)
        } catch {
          request.log.warn('Failed to save encrypted WeChat push channel')
        }
      }
      // A login response carries a bearer credential.
      reply.header('Cache-Control', 'no-store')
      return {
        user,
        accessToken: await reply.jwtSign({ sub: user.id, role: 'authenticated', jti: randomUUID() }),
        expiresAt: Date.now() + expiresIn * 1000,
      }
    } catch {
      request.log.warn('WeChat login service unavailable')
      return reply.code(503).send({ code: 'LOGIN_UNAVAILABLE', message: '微信登录暂时不可用，请重试' })
    }
  })
}

function sessionId(request: FastifyRequest) {
  const compact = (request.headers.authorization || '').trim().split(/\s+/).at(-1) || ''
  return createHash('sha256').update(compact.split('.').slice(0, 2).join('.')).digest('hex')
}
const sessions = new pg.Pool({ connectionString: required('MI_JOB_URL'), max: 4, connectionTimeoutMillis: 3000, statement_timeout: 3000 })
sessions.on('error', () => api.log.warn('Session database connection closed'))
api.addHook('onClose', () => sessions.end())
async function authorize(request: FastifyRequest) {
  const claims = await request.jwtVerify<{ sub?: string; role?: string; iat?: number; exp?: number }>()
  const now = Math.floor(Date.now() / 1000)
  const invalidClaims = (
    typeof claims.sub !== 'string' || (staging && !/^mi-stage-[ab]$/.test(claims.sub)) ||
    typeof claims.iat !== 'number' || !Number.isSafeInteger(claims.iat) || claims.iat < 1 || claims.iat > now ||
    typeof claims.exp !== 'number' || !Number.isSafeInteger(claims.exp) || claims.exp <= now ||
    claims.exp - claims.iat > expiresIn
  )
  if (!claims.sub || claims.role !== 'authenticated' || invalidClaims) return false
  if (!wechat) return true
  try {
    return (await sessions.query('SELECT 1 FROM mi_local.revoked_sessions WHERE fingerprint=$1', [sessionId(request)])).rowCount === 0
  } catch {
    throw Object.assign(new Error('Session service unavailable'), { statusCode: 503 })
  }
}
if (wechat) api.post('/auth/logout', async (request, reply) => {
  if (!await authorize(request)) return reply.code(401).send({ code: 'AUTH_REQUIRED' })
  const { exp } = request.user as { exp: number }
  await sessions.query('INSERT INTO mi_local.revoked_sessions VALUES ($1,to_timestamp($2)) ON CONFLICT DO NOTHING', [sessionId(request),exp])
  return reply.code(204).send()
})
registerPhotos(api, upstream, authorize)
registerVision(api, authorize, sessions, visionDailyQuota)
registerMedicationReminders(api, sessions, authorize, reminderConfig)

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
    if (!await authorize(request)) return reply.code(401).send({ code: 'AUTH_REQUIRED', message: '请重新登录' })
    const target = new URL('/' + path, upstream)
    const queryStart = request.url.indexOf('?')
    if (queryStart !== -1) target.search = request.url.slice(queryStart)
    if (!isRpc && ['PATCH', 'DELETE'].includes(request.method)) {
      const ids = target.searchParams.getAll('id')
      if (ids.length !== 1 || !/^eq\.[1-9]\d{0,18}$/.test(ids[0])) {
        return reply.code(400).send({ code: 'SINGLE_ROW_REQUIRED' })
      }
    }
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
      if (!response.ok) {
        request.log.info({ path, status: response.status }, 'Database request rejected')
        let code: unknown
        try { code = JSON.parse(body || '{}')?.code } catch { code = undefined }
        return reply.code(response.status).send({
          code: typeof code === 'string' && /^[A-Z0-9_]{3,32}$/.test(code) ? code : 'DATA_REJECTED',
          message: '操作未完成，请核对输入或家庭权限',
        })
      }
      reply.code(response.status).type('application/json')
      return body ? reply.send(body) : reply.send()
    } catch {
      return reply.code(503).send({ code: 'DATABASE_UNAVAILABLE', message: '本地数据库暂时不可用，请重试' })
    }
  },
})

const jobs = new pg.Pool({ connectionString: required('MI_JOB_URL'), max: 1, connectionTimeoutMillis: 3000 })
jobs.on('error', () => api.log.warn('Missed-dose database connection closed'))
registerVoice(api, jobs, voiceConfig)
let working = false
async function markMissed() {
  if (working) return
  working = true
  try {
    await jobs.query('SELECT mi_local.mark_missed()')
    if (wechat) await jobs.query('DELETE FROM mi_local.revoked_sessions WHERE expires_at < now()')
  } catch {
    api.log.warn('Missed-dose job failed and will retry')
  } finally {
    working = false
  }
}
const timer = setInterval(markMissed, 5 * 60 * 1000)
const reminderService = createMedicationReminderService(jobs, reminderConfig, {
  logWarn: (message) => api.log.warn(message),
})
let reminderWorking = false
async function runMedicationReminders() {
  if (reminderWorking || !reminderConfig.enabled || !reminderConfig.configured) return
  reminderWorking = true
  try {
    await reminderService.dispatchDueReminders()
  } catch {
    api.log.warn('Medication reminder job failed and will retry')
  } finally {
    reminderWorking = false
  }
}
const reminderTimer = reminderConfig.enabled && reminderConfig.configured
  ? setInterval(runMedicationReminders, 60 * 1000)
  : null
api.addHook('onClose', async () => {
  clearInterval(timer)
  if (reminderTimer) clearInterval(reminderTimer)
  await jobs.end()
})
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => void api.close())
}
await api.listen({ port: Number(process.env.MI_API_PORT || 3000), host: process.env.MI_API_HOST || '127.0.0.1' })
void markMissed()
void runMedicationReminders()
