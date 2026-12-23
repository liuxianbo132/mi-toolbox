import { createHash, createHmac } from 'node:crypto'

/**
 * @param {import('pg').Pool} db
 * @param {{identityKey: Buffer, appId: string, autoRegister?: boolean}} config
 * @param {string} openid
 * @param {string} [defaultDisplayName]
 */
export async function bindIdentity(db, { identityKey, appId, autoRegister = false }, openid, defaultDisplayName = '家庭成员') {
  const legacy = createHash('sha256').update(JSON.stringify([appId, openid])).digest('hex')
  const current = createHmac('sha256', identityKey).update(`${appId}|${openid}`).digest('hex')
  if (autoRegister) {
    const { rows: [row] } = await db.query(
      'SELECT user_id AS id, display_name AS name FROM mi_stage.bind_or_register_wechat_identity($1, $2, $3)',
      [current, legacy, defaultDisplayName],
    )
    return row ?? null
  }
  const { rows: [row] } = await db.query(
    'SELECT user_id AS id, display_name AS name FROM mi_stage.bind_wechat_identity($1, $2)',
    [current, legacy],
  )
  return row ?? null
}
