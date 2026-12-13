import { createHash, createHmac } from 'node:crypto'

/**
 * @param {import('pg').Pool} db
 * @param {{identityKey: Buffer, appId: string}} config
 * @param {string} openid
 */
export async function bindIdentity(db, { identityKey, appId }, openid) {
  const legacy = createHash('sha256').update(JSON.stringify([appId, openid])).digest('hex')
  const current = createHmac('sha256', identityKey).update(`${appId}|${openid}`).digest('hex')
  const { rows: [row] } = await db.query(
    'SELECT user_id AS id, display_name AS name FROM mi_stage.bind_wechat_identity($1, $2)',
    [current, legacy],
  )
  return row ?? null
}
