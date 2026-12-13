import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import pg from 'pg'
import { required } from './settings.js'

export const staging = process.env.MI_BACKEND_PROFILE === 'staging-local'
export const stagingAppId = 'wxstaginglocalsim'
export const stagingIdentities = [
  { account: 'a', id: 'mi-stage-a', name: '合成成员 A' },
  { account: 'b', id: 'mi-stage-b', name: '合成成员 B' },
] as const

function digest(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

export function syntheticOpenId(account: string) {
  return digest('staging-local-only', account)
}

export function identityKey(openid: string) {
  return digest(stagingAppId, openid)
}

export function registerStagingAuth(api: FastifyInstance, expiresIn: number) {
  const dbUrl = new URL(required('MI_STAGING_IDENTITY_URL'))
  if (dbUrl.protocol !== 'postgres:' || dbUrl.host !== 'db:5432' ||
      dbUrl.pathname !== '/mi_toolbox_staging_local' || dbUrl.username !== 'mi_stage_identity') {
    throw new Error('Invalid staging-local identity database')
  }
  const db = new pg.Pool({ connectionString: dbUrl.href, max: 2, connectionTimeoutMillis: 1000 })
  db.on('error', () => api.log.warn('Staging identity connection closed'))
  api.addHook('onClose', () => db.end())
  api.post<{ Body: { appid: string; code: string } }>('/auth/wechat', {
    bodyLimit: 2048,
    schema: {
      body: {
        type: 'object', required: ['appid', 'code'],
        properties: { appid: { type: 'string', maxLength: 40 }, code: { type: 'string', minLength: 1, maxLength: 96 } },
      },
    },
  }, async ({ body }, reply) => {
    if (body.appid !== stagingAppId) return reply.code(403).send({ code: 'APP_NOT_ALLOWED' })
    const url = new URL('http://mock-wechat:3010/sns/jscode2session')
    url.search = new URLSearchParams({ appid: body.appid, js_code: body.code, grant_type: 'authorization_code' }).toString()
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(600) })
      if (!response.ok) return reply.code(503).send({ code: 'MOCK_UNAVAILABLE' })
      const result = await response.json() as { errcode?: number; openid?: string }
      if (result.errcode === 45011) return reply.code(429).send({ code: 'CODE_RATE_LIMITED' })
      if (result.errcode === 40029 || result.errcode === 40163) return reply.code(401).send({ code: 'CODE_INVALID' })
      if (typeof result.openid !== 'string' || !/^[a-f0-9]{64}$/.test(result.openid)) {
        return reply.code(503).send({ code: 'MOCK_UNAVAILABLE' })
      }
      const { rows: [user] } = await db.query<{ id: string; name: string }>(
        'SELECT user_id AS id, display_name AS name FROM mi_stage.identity WHERE identity_key = $1',
        [identityKey(result.openid)],
      )
      if (!user) return reply.code(403).send({ code: 'IDENTITY_NOT_ALLOWED' })
      return {
        user,
        accessToken: await reply.jwtSign({ sub: user.id, role: 'authenticated' }),
        expiresAt: Date.now() + expiresIn * 1000,
      }
    } catch {
      return reply.code(503).send({ code: 'STAGING_LOGIN_UNAVAILABLE' })
    }
  })
}
