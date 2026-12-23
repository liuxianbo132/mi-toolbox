import { createHash, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance } from 'fastify'

export interface VoiceConfig {
  apiKey: string
  householdId: number
  householdIdParam: string
}

export interface VoiceQueryable {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>
}

export function readVoiceConfig(env: NodeJS.ProcessEnv = process.env): VoiceConfig | null {
  const apiKey = (env.MI_VOICE_API_KEY || '').trim()
  const householdRaw = (env.MI_VOICE_HOUSEHOLD_ID || '').trim()
  if (!apiKey && !householdRaw) return null
  if (!apiKey || !householdRaw) {
    throw new Error('Invalid voice config: MI_VOICE_API_KEY and MI_VOICE_HOUSEHOLD_ID must both be set')
  }
  if (apiKey.length < 32) {
    throw new Error('Invalid MI_VOICE_API_KEY: must be at least 32 characters')
  }
  if (!/^[1-9]\d{0,18}$/.test(householdRaw)) {
    throw new Error('Invalid MI_VOICE_HOUSEHOLD_ID: must be a positive integer')
  }
  const householdId = Number(householdRaw)
  if (!Number.isSafeInteger(householdId) || householdId <= 0) {
    throw new Error('Invalid MI_VOICE_HOUSEHOLD_ID: must be a safe positive integer')
  }
  return { apiKey, householdId, householdIdParam: householdRaw }
}

export function verifyVoiceKey(expectedKey: string, provided: unknown): boolean {
  if (typeof provided !== 'string' || provided.length === 0) return false
  const expectedDigest = createHash('sha256').update(expectedKey).digest()
  const providedDigest = createHash('sha256').update(provided).digest()
  return timingSafeEqual(expectedDigest, providedDigest)
}

export function registerVoice(
  api: FastifyInstance,
  db: VoiceQueryable,
  config: VoiceConfig | null,
) {
  if (!config) return

  api.get('/voice/summary', async (request, reply) => {
    const providedKey = request.headers['x-voice-key']
    if (typeof providedKey !== 'string' || !verifyVoiceKey(config.apiKey, providedKey)) {
      return reply.code(401).send({ code: 'VOICE_UNAUTHORIZED', message: '未授权的语音查询请求' })
    }

    try {
      const { rows } = await db.query(
        'SELECT item_id, name, category, unit, total_quantity, locations, earliest_expiry, expiry_status FROM mi_local.voice_household_summary($1)',
        [config.householdIdParam],
      )
      const items = rows.map((row) => {
        const expiryRaw = row.earliest_expiry
        const earliestExpiry = expiryRaw instanceof Date
          ? expiryRaw.toISOString().slice(0, 10)
          : (typeof expiryRaw === 'string' && expiryRaw.length >= 10 ? expiryRaw.slice(0, 10) : null)
        const status = row.expiry_status === 'expired' || row.expiry_status === 'soon' ? row.expiry_status : 'ok'
        return {
          id: Number(row.item_id),
          name: String(row.name ?? ''),
          category: String(row.category ?? 'other'),
          unit: String(row.unit ?? '件'),
          totalQuantity: Number(row.total_quantity ?? 0),
          locations: Array.isArray(row.locations) ? row.locations.map((x) => String(x)) : [],
          earliestExpiry,
          expiryStatus: status,
        }
      })

      let expired = 0
      let soon = 0
      let ok = 0
      for (const item of items) {
        if (item.expiryStatus === 'expired') expired++
        else if (item.expiryStatus === 'soon') soon++
        else ok++
      }

      return {
        ok: true,
        householdId: config.householdId,
        generatedAt: new Date().toISOString(),
        counts: { total: items.length, expired, soon, ok },
        items,
      }
    } catch {
      request.log.warn('Voice summary query failed')
      return reply.code(503).send({ code: 'VOICE_UNAVAILABLE', message: '语音摘要服务暂时不可用' })
    }
  })
}
