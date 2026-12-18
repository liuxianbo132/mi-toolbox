import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'

export interface ReminderFieldMap {
  itemName: string
  scheduledTime: string
  memberName: string
  tips: string
}

export interface MedicationReminderConfig {
  enabled: boolean
  configured: boolean
  subscribeConfigured: boolean
  wecomAppConfigured: boolean
  appId: string
  appSecret: string
  templateId: string
  openidKey: Buffer | null
  apiBase: string
  timeoutMs: number
  leadMinutes: number
  graceMinutes: number
  timeZone: string
  page: string
  miniprogramState: 'developer' | 'trial' | 'formal'
  fieldMap: ReminderFieldMap
  webhookUrl: string
  webhookType: 'auto' | 'wecom' | 'pushplus' | 'generic'
  wecomCorpId: string
  wecomAgentId: number
  wecomSecret: string
  wecomToUser: string
  wecomApiBase: string
}

export interface Queryable {
  query: (text: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }>
}

export interface DueReminderRow {
  dose_id: string | number
  household_id: string | number
  plan_id: string | number
  scheduled_at: string | Date
  item_name: string
  patient_name: string
  recipient_user_id: string
  recipient_role: 'patient' | 'admin' | 'patient_admin'
}

export interface EncryptedOpenIdRecord {
  openid_ciphertext: Buffer
  openid_iv: Buffer
  openid_tag: Buffer
}

export interface DispatchSummary {
  scanned: number
  sent: number
  skippedNoQuota: number
  skippedNoChannel: number
  failed: number
  webhookSent?: number
  wecomAppSent?: number
}

const OFFICIAL_WECHAT_API_BASE = 'https://api.weixin.qq.com'
const OFFICIAL_WECOM_API_BASE = 'https://qyapi.weixin.qq.com'
const DEFAULT_FIELD_MAP: ReminderFieldMap = {
  itemName: 'thing2',
  scheduledTime: 'time3',
  tips: 'thing5',
  memberName: 'thing6',
}
const MAX_QUOTA_PER_USER = 50

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (raw === undefined || raw === '') return fallback
  if (!/^\d+$/.test(raw)) throw new Error(`Invalid ${name}`)
  const value = Number(raw)
  if (value < min || value > max) throw new Error(`Invalid ${name}`)
  return value
}

function parseApiBase(raw: string | undefined, env: NodeJS.ProcessEnv): string {
  if (!raw) return OFFICIAL_WECHAT_API_BASE
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('Invalid MI_MED_REMINDER_API_BASE')
  }
  const normalized = parsed.origin
  if (normalized === OFFICIAL_WECHAT_API_BASE) return normalized
  const allowNonOfficial = env.NODE_ENV !== 'production'
  const isLocalMock = parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === 'mock-wechat')
  if (!allowNonOfficial || !isLocalMock) {
    throw new Error('Invalid MI_MED_REMINDER_API_BASE')
  }
  return normalized
}

function parseFieldMap(raw: string | undefined): ReminderFieldMap {
  if (!raw) return { ...DEFAULT_FIELD_MAP }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('Invalid MI_MED_REMINDER_FIELD_MAP')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid MI_MED_REMINDER_FIELD_MAP')
  }
  const obj = parsed as Record<string, unknown>
  const next: ReminderFieldMap = { ...DEFAULT_FIELD_MAP }
  for (const key of ['itemName', 'scheduledTime', 'memberName', 'tips'] as const) {
    if (obj[key] !== undefined) {
      if (typeof obj[key] !== 'string' || !/^[a-z]+[0-9]{1,3}$/.test(obj[key])) {
        throw new Error(`Invalid MI_MED_REMINDER_FIELD_MAP.${key}`)
      }
      next[key] = obj[key]
    }
  }
  return next
}

function parseWebhookUrl(raw: string | undefined, env: NodeJS.ProcessEnv): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return ''
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Invalid MI_MED_REMINDER_WEBHOOK_URL')
  }
  if (parsed.protocol === 'https:') return parsed.href
  const isLocalTest = env.NODE_ENV !== 'production' && parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
  if (!isLocalTest) throw new Error('Invalid MI_MED_REMINDER_WEBHOOK_URL')
  return parsed.href
}

function parseWebhookType(raw: string | undefined): 'auto' | 'wecom' | 'pushplus' | 'generic' {
  const value = (raw || 'auto').trim().toLowerCase()
  if (value === 'auto' || value === 'wecom' || value === 'pushplus' || value === 'generic') return value
  throw new Error('Invalid MI_MED_REMINDER_WEBHOOK_TYPE')
}

export function buildWebhookPayload(
  row: DueReminderRow,
  config: MedicationReminderConfig,
): Record<string, unknown> {
  const scheduledTime = formatWechatTime(row.scheduled_at, config.timeZone)
  const itemName = truncateWechatThing(row.item_name, 20)
  const patientName = truncateWechatThing(row.patient_name, 20)
  const resolvedType = config.webhookType !== 'auto'
    ? config.webhookType
    : config.webhookUrl.includes('qyapi.weixin.qq.com')
      ? 'wecom'
      : config.webhookUrl.includes('pushplus.plus')
        ? 'pushplus'
        : 'generic'
  const summaryText = `**用药提醒**\n> 药品：${itemName}\n> 服药人：${patientName}\n> 时间：${scheduledTime}\n> 提示：请按时服药并在小咪掌家记打卡`
  if (resolvedType === 'wecom') {
    return { msgtype: 'markdown', markdown: { content: summaryText } }
  }
  if (resolvedType === 'pushplus') {
    return { title: `用药提醒：${itemName}`, content: summaryText, template: 'markdown' }
  }
  return {
    event: 'medication_reminder',
    doseId: row.dose_id,
    itemName,
    patientName,
    scheduledTime,
    tips: '请按时服药并在小咪掌家记打卡',
  }
}

function parseWecomApiBase(raw: string | undefined, env: NodeJS.ProcessEnv): string {
  if (!raw) return OFFICIAL_WECOM_API_BASE
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('Invalid MI_WECOM_API_BASE')
  }
  const normalized = parsed.origin
  if (normalized === OFFICIAL_WECOM_API_BASE) return normalized
  const allowNonOfficial = env.NODE_ENV !== 'production'
  const isLocalMock = parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === 'mock-wecom')
  if (!allowNonOfficial || !isLocalMock) {
    throw new Error('Invalid MI_WECOM_API_BASE')
  }
  return normalized
}

export function buildWecomAppPayload(
  row: DueReminderRow,
  config: MedicationReminderConfig,
) {
  const scheduledTime = formatWechatTime(row.scheduled_at, config.timeZone)
  const itemName = truncateWechatThing(row.item_name, 40)
  const patientName = truncateWechatThing(row.patient_name, 20)
  // 普通微信通过企业微信「微信插件」接收应用消息时，text 类型兼容最好（markdown 在微信插件中不受支持）。
  const content = [
    '【小咪用药提醒】',
    `药品：${itemName}`,
    `服药人：${patientName}`,
    `时间：${scheduledTime}`,
    '提示：请按时服药并在小咪掌家记打卡',
  ].join('\n')
  return {
    touser: config.wecomToUser || '@all',
    msgtype: 'text',
    agentid: config.wecomAgentId,
    text: { content },
    safe: 0,
  }
}

export function readMedicationReminderConfig(env: NodeJS.ProcessEnv): MedicationReminderConfig {
  const flag = env.MI_MED_REMINDER_ENABLED
  if (!flag || flag === '0') {
    return {
      enabled: false,
      configured: false,
      subscribeConfigured: false,
      wecomAppConfigured: false,
      appId: '',
      appSecret: '',
      templateId: '',
      openidKey: null,
      apiBase: OFFICIAL_WECHAT_API_BASE,
      timeoutMs: 3000,
      leadMinutes: 0,
      graceMinutes: 10,
      timeZone: 'Asia/Shanghai',
      page: 'pages/medication/medication',
      miniprogramState: 'formal',
      fieldMap: { ...DEFAULT_FIELD_MAP },
      webhookUrl: '',
      webhookType: 'auto',
      wecomCorpId: '',
      wecomAgentId: 0,
      wecomSecret: '',
      wecomToUser: '@all',
      wecomApiBase: OFFICIAL_WECOM_API_BASE,
    }
  }
  if (flag !== '1') throw new Error('Invalid MI_MED_REMINDER_ENABLED')

  const templateId = (env.MI_MED_REMINDER_TEMPLATE_ID || '').trim()
  if (templateId && !/^[A-Za-z0-9_-]{8,128}$/.test(templateId)) {
    throw new Error('Invalid MI_MED_REMINDER_TEMPLATE_ID')
  }

  const webhookUrl = parseWebhookUrl(env.MI_MED_REMINDER_WEBHOOK_URL, env)
  const webhookType = parseWebhookType(env.MI_MED_REMINDER_WEBHOOK_TYPE)

  const wecomCorpId = (env.MI_WECOM_CORP_ID || '').trim()
  const wecomAgentIdRaw = (env.MI_WECOM_AGENT_ID || '').trim()
  const wecomSecret = (env.MI_WECOM_SECRET || '').trim()
  const wecomToUser = (env.MI_WECOM_TO_USER || '@all').trim() || '@all'
  const anyWecom = Boolean(wecomCorpId || wecomAgentIdRaw || wecomSecret)
  let wecomAgentId = 0
  if (anyWecom) {
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(wecomCorpId)) throw new Error('Invalid MI_WECOM_CORP_ID')
    wecomAgentId = parsePositiveInt(wecomAgentIdRaw, 0, 1, 999_999_999, 'MI_WECOM_AGENT_ID')
    if (wecomAgentId <= 0) throw new Error('Invalid MI_WECOM_AGENT_ID')
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(wecomSecret)) throw new Error('Invalid MI_WECOM_SECRET')
    if (!/^(@all|[A-Za-z0-9_.-]+(\|[A-Za-z0-9_.-]+)*)$/.test(wecomToUser)) {
      throw new Error('Invalid MI_WECOM_TO_USER')
    }
  }
  const wecomAppConfigured = anyWecom

  const openidKeyHex = (env.MI_MED_REMINDER_OPENID_KEY || '').trim()
  const needsOpenidKey = Boolean(templateId) || (!wecomAppConfigured && !webhookUrl)
  if (openidKeyHex && !/^[0-9a-f]{64}$/i.test(openidKeyHex)) {
    throw new Error('Invalid MI_MED_REMINDER_OPENID_KEY')
  }
  if (needsOpenidKey && !openidKeyHex) {
    throw new Error('Invalid MI_MED_REMINDER_OPENID_KEY')
  }

  const appId = (env.MI_WECHAT_APP_ID || '').trim()
  const appSecret = (env.MI_WECHAT_APP_SECRET || '').trim()
  const subscribeConfigured = Boolean(templateId && appId && appSecret && openidKeyHex)
  const configured = Boolean(subscribeConfigured || wecomAppConfigured || webhookUrl)

  const stateRaw = (env.MI_MED_REMINDER_MINIPROGRAM_STATE || 'formal').trim()
  if (stateRaw !== 'developer' && stateRaw !== 'trial' && stateRaw !== 'formal') {
    throw new Error('Invalid MI_MED_REMINDER_MINIPROGRAM_STATE')
  }

  const page = (env.MI_MED_REMINDER_PAGE || 'pages/medication/medication').trim()
  if (!/^[a-zA-Z0-9/_-]{1,128}$/.test(page)) {
    throw new Error('Invalid MI_MED_REMINDER_PAGE')
  }

  return {
    enabled: true,
    configured,
    subscribeConfigured,
    wecomAppConfigured,
    appId,
    appSecret,
    templateId,
    openidKey: openidKeyHex ? Buffer.from(openidKeyHex, 'hex') : null,
    apiBase: parseApiBase(env.MI_MED_REMINDER_API_BASE, env),
    timeoutMs: parsePositiveInt(env.MI_MED_REMINDER_TIMEOUT_MS, 3000, 200, 10_000, 'MI_MED_REMINDER_TIMEOUT_MS'),
    leadMinutes: parsePositiveInt(env.MI_MED_REMINDER_LEAD_MINUTES, 0, 0, 60, 'MI_MED_REMINDER_LEAD_MINUTES'),
    graceMinutes: parsePositiveInt(env.MI_MED_REMINDER_GRACE_MINUTES, 10, 0, 120, 'MI_MED_REMINDER_GRACE_MINUTES'),
    timeZone: (env.MI_MED_REMINDER_TIMEZONE || 'Asia/Shanghai').trim(),
    page,
    miniprogramState: stateRaw,
    fieldMap: parseFieldMap(env.MI_MED_REMINDER_FIELD_MAP),
    webhookUrl,
    webhookType,
    wecomCorpId,
    wecomAgentId,
    wecomSecret,
    wecomToUser,
    wecomApiBase: parseWecomApiBase(env.MI_WECOM_API_BASE, env),
  }
}

export function encryptOpenId(openid: string, userId: string, key: Buffer): EncryptedOpenIdRecord {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(userId, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(openid, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    openid_ciphertext: ciphertext,
    openid_iv: iv,
    openid_tag: tag,
  }
}

export function decryptOpenId(record: EncryptedOpenIdRecord, userId: string, key: Buffer): string {
  const decipher = createDecipheriv('aes-256-gcm', key, record.openid_iv)
  decipher.setAAD(Buffer.from(userId, 'utf8'))
  decipher.setAuthTag(record.openid_tag)
  const plaintext = Buffer.concat([decipher.update(record.openid_ciphertext), decipher.final()])
  return plaintext.toString('utf8')
}

export async function saveEncryptedOpenId(
  db: Queryable,
  userId: string,
  openid: string,
  key: Buffer,
): Promise<void> {
  const encrypted = encryptOpenId(openid, userId, key)
  await db.query(
    `INSERT INTO mi_local.wechat_push_channels (user_id, openid_ciphertext, openid_iv, openid_tag, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (user_id) DO UPDATE
       SET openid_ciphertext = EXCLUDED.openid_ciphertext,
           openid_iv = EXCLUDED.openid_iv,
           openid_tag = EXCLUDED.openid_tag,
           updated_at = now()`,
    [userId, encrypted.openid_ciphertext, encrypted.openid_iv, encrypted.openid_tag],
  )
}

export function truncateWechatThing(value: string, maxChars = 20): string {
  const cleaned = String(value || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const chars = Array.from(cleaned)
  if (chars.length <= maxChars) return cleaned || '用药提醒'
  return chars.slice(0, Math.max(1, maxChars - 1)).join('') + '…'
}

export function formatWechatTime(input: string | Date, timeZone = 'Asia/Shanghai'): string {
  const date = input instanceof Date ? input : new Date(input)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]))
  const hour = map.hour === '24' ? '00' : map.hour
  return `${map.year}年${map.month}月${map.day}日 ${hour}:${map.minute}`
}

export function buildSubscribePayload(
  row: DueReminderRow,
  openid: string,
  config: MedicationReminderConfig,
) {
  const tips = row.recipient_role === 'admin'
    ? `请提醒${row.patient_name}按时服药`
    : '请按时服药并在小程序打卡'
  return {
    touser: openid,
    template_id: config.templateId,
    page: config.page,
    miniprogram_state: config.miniprogramState,
    lang: 'zh_CN',
    data: {
      [config.fieldMap.itemName]: { value: truncateWechatThing(row.item_name, 20) },
      [config.fieldMap.scheduledTime]: { value: formatWechatTime(row.scheduled_at, config.timeZone) },
      [config.fieldMap.memberName]: { value: truncateWechatThing(row.patient_name, 20) },
      [config.fieldMap.tips]: { value: truncateWechatThing(tips, 20) },
    },
  }
}

export function createStableTokenClient(
  config: Pick<MedicationReminderConfig, 'appId' | 'appSecret' | 'apiBase' | 'timeoutMs'>,
  fetchImpl: typeof fetch = fetch,
  nowImpl: () => number = Date.now,
) {
  let cachedToken = ''
  let expiresAt = 0
  let inflight: Promise<string> | null = null

  async function requestToken(forceRefresh: boolean): Promise<string> {
    const response = await fetchImpl(new URL('/cgi-bin/stable_token', config.apiBase), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credential',
        appid: config.appId,
        secret: config.appSecret,
        force_refresh: forceRefresh,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(config.timeoutMs),
    })
    if (!response.ok) throw new Error(`stable_token HTTP ${response.status}`)
    const body = await response.json() as { access_token?: unknown; expires_in?: unknown; errcode?: unknown }
    if (typeof body.access_token !== 'string' || !body.access_token) {
      throw new Error(`stable_token rejected (${String(body.errcode ?? 'unknown')})`)
    }
    const ttlSeconds = typeof body.expires_in === 'number' && body.expires_in > 360 ? body.expires_in : 7200
    cachedToken = body.access_token
    expiresAt = nowImpl() + (ttlSeconds - 300) * 1000
    return cachedToken
  }

  return {
    async getToken(forceRefresh = false): Promise<string> {
      if (!forceRefresh && cachedToken && nowImpl() < expiresAt) return cachedToken
      if (forceRefresh) {
        cachedToken = ''
        expiresAt = 0
      }
      if (!inflight) {
        inflight = requestToken(forceRefresh).finally(() => {
          inflight = null
        })
      }
      return inflight
    },
    invalidate() {
      cachedToken = ''
      expiresAt = 0
    },
  }
}

export function createWecomTokenClient(
  config: Pick<MedicationReminderConfig, 'wecomCorpId' | 'wecomSecret' | 'wecomApiBase' | 'timeoutMs'>,
  fetchImpl: typeof fetch = fetch,
  nowImpl: () => number = Date.now,
) {
  let cachedToken = ''
  let expiresAt = 0
  let inflight: Promise<string> | null = null

  async function requestToken(): Promise<string> {
    const url = new URL('/cgi-bin/gettoken', config.wecomApiBase)
    url.search = new URLSearchParams({
      corpid: config.wecomCorpId,
      corpsecret: config.wecomSecret,
    }).toString()
    const response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(config.timeoutMs),
    })
    if (!response.ok) throw new Error(`wecom gettoken HTTP ${response.status}`)
    const body = await response.json() as { access_token?: unknown; expires_in?: unknown; errcode?: unknown }
    if (typeof body.access_token !== 'string' || !body.access_token || (typeof body.errcode === 'number' && body.errcode !== 0)) {
      throw new Error(`wecom gettoken rejected (${String(body.errcode ?? 'unknown')})`)
    }
    const ttlSeconds = typeof body.expires_in === 'number' && body.expires_in > 360 ? body.expires_in : 7200
    cachedToken = body.access_token
    expiresAt = nowImpl() + (ttlSeconds - 300) * 1000
    return cachedToken
  }

  return {
    async getToken(forceRefresh = false): Promise<string> {
      if (!forceRefresh && cachedToken && nowImpl() < expiresAt) return cachedToken
      if (forceRefresh) {
        cachedToken = ''
        expiresAt = 0
      }
      if (!inflight) {
        inflight = requestToken().finally(() => {
          inflight = null
        })
      }
      return inflight
    },
    invalidate() {
      cachedToken = ''
      expiresAt = 0
    },
  }
}

export function createMedicationReminderService(
  db: Queryable,
  config: MedicationReminderConfig,
  options: { fetchImpl?: typeof fetch; nowImpl?: () => number; logWarn?: (msg: string) => void } = {},
) {
  const fetchImpl = options.fetchImpl ?? fetch
  const nowImpl = options.nowImpl ?? Date.now
  const logWarn = options.logWarn ?? (() => {})
  const tokenClient = createStableTokenClient(config, fetchImpl, nowImpl)
  const wecomTokenClient = createWecomTokenClient(config, fetchImpl, nowImpl)

  async function sendWechatMessage(payload: ReturnType<typeof buildSubscribePayload>): Promise<{ ok: boolean; errcode: number }> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await tokenClient.getToken(attempt === 1)
      const url = new URL('/cgi-bin/message/subscribe/send', config.apiBase)
      url.search = new URLSearchParams({ access_token: token }).toString()
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(config.timeoutMs),
      })
      if (!response.ok) return { ok: false, errcode: -response.status }
      const body = await response.json() as { errcode?: unknown }
      const errcode = typeof body.errcode === 'number' ? body.errcode : -1
      if (errcode === 0) return { ok: true, errcode: 0 }
      if ((errcode === 40001 || errcode === 42001) && attempt === 0) {
        tokenClient.invalidate()
        continue
      }
      return { ok: false, errcode }
    }
    return { ok: false, errcode: -1 }
  }

  async function sendWebhook(row: DueReminderRow): Promise<boolean> {
    if (!config.webhookUrl) return false
    const claim = await db.query(
      `INSERT INTO mi_local.medication_reminder_deliveries
         (dose_id, recipient_user_id, recipient_role, template_id, status)
       VALUES ($1, '__webhook__', 'admin', 'webhook', 'sending')
       ON CONFLICT (dose_id, recipient_user_id) DO NOTHING
       RETURNING id`,
      [row.dose_id],
    )
    if (!claim.rows.length) return false
    const deliveryId = claim.rows[0].id
    try {
      const response = await fetchImpl(config.webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildWebhookPayload(row, config)),
        redirect: 'error',
        signal: AbortSignal.timeout(config.timeoutMs),
      })
      if (response.ok) {
        await db.query(
          "UPDATE mi_local.medication_reminder_deliveries SET status = 'sent', wechat_errcode = 0, sent_at = now() WHERE id = $1",
          [deliveryId],
        )
        return true
      }
      await db.query(
        "UPDATE mi_local.medication_reminder_deliveries SET status = 'failed', wechat_errcode = $2 WHERE id = $1",
        [deliveryId, -response.status],
      )
      logWarn(`Medication reminder webhook failed dose=${row.dose_id} status=${response.status}`)
      return false
    } catch {
      await db.query(
        "UPDATE mi_local.medication_reminder_deliveries SET status = 'failed', wechat_errcode = -1 WHERE id = $1",
        [deliveryId],
      )
      logWarn(`Medication reminder webhook error dose=${row.dose_id}`)
      return false
    }
  }

  async function sendWecomAppMessage(row: DueReminderRow): Promise<boolean> {
    if (!config.wecomAppConfigured) return false
    const claim = await db.query(
      `INSERT INTO mi_local.medication_reminder_deliveries
         (dose_id, recipient_user_id, recipient_role, template_id, status)
       VALUES ($1, '__wecom_app__', 'admin', 'wecom_app', 'sending')
       ON CONFLICT (dose_id, recipient_user_id) DO NOTHING
       RETURNING id`,
      [row.dose_id],
    )
    if (!claim.rows.length) return false
    const deliveryId = claim.rows[0].id
    const payload = buildWecomAppPayload(row, config)
    try {
      let lastErrcode = -1
      for (let attempt = 0; attempt < 2; attempt++) {
        const token = await wecomTokenClient.getToken(attempt === 1)
        const url = new URL('/cgi-bin/message/send', config.wecomApiBase)
        url.search = new URLSearchParams({ access_token: token }).toString()
        const response = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          redirect: 'error',
          signal: AbortSignal.timeout(config.timeoutMs),
        })
        if (!response.ok) {
          lastErrcode = -response.status
          break
        }
        const body = await response.json() as { errcode?: unknown }
        const errcode = typeof body.errcode === 'number' ? body.errcode : -1
        if (errcode === 0) {
          await db.query(
            "UPDATE mi_local.medication_reminder_deliveries SET status = 'sent', wechat_errcode = 0, sent_at = now() WHERE id = $1",
            [deliveryId],
          )
          return true
        }
        lastErrcode = errcode
        if ((errcode === 40001 || errcode === 40014 || errcode === 42001) && attempt === 0) {
          wecomTokenClient.invalidate()
          continue
        }
        break
      }
      await db.query(
        "UPDATE mi_local.medication_reminder_deliveries SET status = 'failed', wechat_errcode = $2 WHERE id = $1",
        [deliveryId, lastErrcode],
      )
      logWarn(`Medication reminder wecom_app failed dose=${row.dose_id} errcode=${lastErrcode}`)
      return false
    } catch {
      await db.query(
        "UPDATE mi_local.medication_reminder_deliveries SET status = 'failed', wechat_errcode = -1 WHERE id = $1",
        [deliveryId],
      )
      logWarn(`Medication reminder wecom_app error dose=${row.dose_id}`)
      return false
    }
  }

  async function dispatchDueReminders(): Promise<DispatchSummary> {
    const summary: DispatchSummary = { scanned: 0, sent: 0, skippedNoQuota: 0, skippedNoChannel: 0, failed: 0, webhookSent: 0, wecomAppSent: 0 }
    if (!config.enabled || !config.configured) return summary

    const { rows } = await db.query(
      'SELECT dose_id, household_id, plan_id, scheduled_at, item_name, patient_name, recipient_user_id, recipient_role FROM mi_local.find_due_medication_reminders($1, $2)',
      [config.leadMinutes, config.graceMinutes],
    )
    summary.scanned = rows.length

    const wecomHandledDoses = new Set<string>()
    const webhookHandledDoses = new Set<string>()
    for (const row of rows as DueReminderRow[]) {
      const doseKey = String(row.dose_id)
      if (config.wecomAppConfigured && !wecomHandledDoses.has(doseKey)) {
        wecomHandledDoses.add(doseKey)
        if (await sendWecomAppMessage(row)) summary.wecomAppSent = (summary.wecomAppSent || 0) + 1
      }
      if (config.webhookUrl && !webhookHandledDoses.has(doseKey)) {
        webhookHandledDoses.add(doseKey)
        if (await sendWebhook(row)) summary.webhookSent = (summary.webhookSent || 0) + 1
      }
      if (!config.subscribeConfigured || !config.openidKey) continue
      const claim = await db.query(
        `INSERT INTO mi_local.medication_reminder_deliveries
           (dose_id, recipient_user_id, recipient_role, template_id, status)
         VALUES ($1, $2, $3, $4, 'sending')
         ON CONFLICT (dose_id, recipient_user_id) DO UPDATE
           SET status = 'sending',
               recipient_role = EXCLUDED.recipient_role,
               template_id = EXCLUDED.template_id,
               wechat_errcode = NULL
         WHERE mi_local.medication_reminder_deliveries.status NOT IN ('sending', 'sent', 'failed')
         RETURNING id`,
        [row.dose_id, row.recipient_user_id, row.recipient_role, config.templateId],
      )
      if (!claim.rows.length) continue
      const deliveryId = claim.rows[0].id

      const channelRes = await db.query(
        'SELECT openid_ciphertext, openid_iv, openid_tag FROM mi_local.wechat_push_channels WHERE user_id = $1',
        [row.recipient_user_id],
      )
      if (!channelRes.rows.length) {
        await db.query(
          "UPDATE mi_local.medication_reminder_deliveries SET status = 'skipped_no_channel' WHERE id = $1",
          [deliveryId],
        )
        summary.skippedNoChannel++
        continue
      }

      const quotaRes = await db.query(
        `UPDATE mi_local.medication_reminder_subscriptions
         SET remaining_count = remaining_count - 1, updated_at = now()
         WHERE user_id = $1 AND template_id = $2 AND remaining_count > 0
         RETURNING remaining_count`,
        [row.recipient_user_id, config.templateId],
      )
      if (!quotaRes.rows.length) {
        await db.query(
          "UPDATE mi_local.medication_reminder_deliveries SET status = 'skipped_no_quota' WHERE id = $1",
          [deliveryId],
        )
        summary.skippedNoQuota++
        continue
      }

      let openid: string
      try {
        openid = decryptOpenId(channelRes.rows[0] as EncryptedOpenIdRecord, row.recipient_user_id, config.openidKey)
      } catch {
        await db.query(
          `UPDATE mi_local.medication_reminder_subscriptions
           SET remaining_count = LEAST(remaining_count + 1, $3), updated_at = now()
           WHERE user_id = $1 AND template_id = $2`,
          [row.recipient_user_id, config.templateId, MAX_QUOTA_PER_USER],
        )
        await db.query(
          "UPDATE mi_local.medication_reminder_deliveries SET status = 'skipped_no_channel' WHERE id = $1",
          [deliveryId],
        )
        summary.skippedNoChannel++
        continue
      }

      try {
        const result = await sendWechatMessage(buildSubscribePayload(row, openid, config))
        if (result.ok) {
          await db.query(
            "UPDATE mi_local.medication_reminder_deliveries SET status = 'sent', wechat_errcode = 0, sent_at = now() WHERE id = $1",
            [deliveryId],
          )
          summary.sent++
        } else {
          if (result.errcode === 43101) {
            await db.query(
              'UPDATE mi_local.medication_reminder_subscriptions SET remaining_count = 0, updated_at = now() WHERE user_id = $1 AND template_id = $2',
              [row.recipient_user_id, config.templateId],
            )
          } else {
            await db.query(
              `UPDATE mi_local.medication_reminder_subscriptions
               SET remaining_count = LEAST(remaining_count + 1, $3), updated_at = now()
               WHERE user_id = $1 AND template_id = $2`,
              [row.recipient_user_id, config.templateId, MAX_QUOTA_PER_USER],
            )
          }
          await db.query(
            "UPDATE mi_local.medication_reminder_deliveries SET status = 'failed', wechat_errcode = $2 WHERE id = $1",
            [deliveryId, result.errcode],
          )
          logWarn(`Medication reminder failed dose=${row.dose_id} role=${row.recipient_role} errcode=${result.errcode}`)
          summary.failed++
        }
      } catch {
        logWarn(`Medication reminder upstream error dose=${row.dose_id} role=${row.recipient_role} errcode=-1`)
        await db.query(
          `UPDATE mi_local.medication_reminder_subscriptions
           SET remaining_count = LEAST(remaining_count + 1, $3), updated_at = now()
           WHERE user_id = $1 AND template_id = $2`,
          [row.recipient_user_id, config.templateId, MAX_QUOTA_PER_USER],
        )
        await db.query(
          "UPDATE mi_local.medication_reminder_deliveries SET status = 'failed', wechat_errcode = -1 WHERE id = $1",
          [deliveryId],
        )
        summary.failed++
      }
    }

    return summary
  }

  return { dispatchDueReminders }
}

export function registerMedicationReminders(
  api: FastifyInstance,
  db: Queryable,
  authorize: (r: FastifyRequest) => Promise<boolean>,
  config: MedicationReminderConfig,
) {
  api.get('/reminders/medication/status', async (request, reply) => {
    if (!await authorize(request)) return reply.code(401).send({ code: 'AUTH_REQUIRED', message: '请重新登录' })
    const userId = (request.user as { sub: string }).sub
    if (!config.enabled || !config.subscribeConfigured) {
      return {
        enabled: config.enabled,
        configured: false,
        wecomAppConfigured: config.wecomAppConfigured,
        templateId: '',
        remainingCount: 0,
        hasPushChannel: false,
        recentSkippedNoQuota: 0,
      }
    }
    try {
      const [subRes, channelRes, skippedRes] = await Promise.all([
        db.query(
          'SELECT remaining_count FROM mi_local.medication_reminder_subscriptions WHERE user_id = $1 AND template_id = $2',
          [userId, config.templateId],
        ),
        db.query(
          'SELECT 1 FROM mi_local.wechat_push_channels WHERE user_id = $1',
          [userId],
        ),
        db.query(
          `SELECT count(*)::integer AS cnt
           FROM mi_local.medication_reminder_deliveries
           WHERE recipient_user_id = $1
             AND status = 'skipped_no_quota'
             AND created_at >= now() - interval '7 days'`,
          [userId],
        ),
      ])
      return {
        enabled: true,
        configured: true,
        wecomAppConfigured: config.wecomAppConfigured,
        templateId: config.templateId,
        remainingCount: Number(subRes.rows[0]?.remaining_count || 0),
        hasPushChannel: channelRes.rows.length > 0,
        recentSkippedNoQuota: Number(skippedRes.rows[0]?.cnt || 0),
      }
    } catch {
      return reply.code(503).send({ code: 'REMINDER_UNAVAILABLE', message: '用药提醒服务暂时不可用' })
    }
  })

  api.post<{ Body: { templateId?: unknown; count?: unknown } | null }>('/reminders/medication/subscribe', {
    bodyLimit: 1024,
  }, async (request, reply) => {
    if (!await authorize(request)) return reply.code(401).send({ code: 'AUTH_REQUIRED', message: '请重新登录' })
    if (!config.enabled || !config.subscribeConfigured) {
      return reply.code(409).send({ code: 'REMINDER_NOT_CONFIGURED', message: '微信用药提醒尚未配置模板' })
    }
    const templateId = typeof request.body?.templateId === 'string' ? request.body.templateId.trim() : ''
    if (!templateId || templateId !== config.templateId) {
      return reply.code(400).send({ code: 'INVALID_TEMPLATE_ID', message: '订阅模板不匹配' })
    }
    // 微信一次性订阅单次用户授权仅对应 1 条发送资格，拒绝客户端放大 count。
    if (request.body?.count !== undefined && request.body.count !== 1) {
      return reply.code(400).send({ code: 'INVALID_COUNT', message: '单次订阅仅支持增加 1 次提醒资格' })
    }
    const userId = (request.user as { sub: string }).sub
    try {
      const { rows: [row] } = await db.query(
        `INSERT INTO mi_local.medication_reminder_subscriptions (user_id, template_id, remaining_count, updated_at)
         VALUES ($1, $2, 1, now())
         ON CONFLICT (user_id, template_id) DO UPDATE
           SET remaining_count = LEAST(mi_local.medication_reminder_subscriptions.remaining_count + 1, $3::integer),
               updated_at = now()
         RETURNING remaining_count`,
        [userId, templateId, MAX_QUOTA_PER_USER],
      )
      return {
        ok: true,
        templateId,
        remainingCount: Number(row?.remaining_count || 0),
      }
    } catch {
      return reply.code(503).send({ code: 'REMINDER_UNAVAILABLE', message: '用药提醒服务暂时不可用' })
    }
  })
}
