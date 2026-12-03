import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { createLocalClient } from '../utils/local-api-client.js'

const port = process.env.MI_COMPOSE_API_PORT || '3000'
assert.ok(/^\d{1,5}$/.test(port) && Number(port) > 0 && Number(port) <= 65535, 'Expected a valid loopback API port')
const base = `http://127.0.0.1:${port}`
const json = { 'content-type': 'application/json' }
async function request(path, options) {
  return fetch(base + path, { redirect: 'error', signal: AbortSignal.timeout(12000), ...options })
}
function client() {
  const storage = new Map()
  return createLocalClient({
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    request({ url, method, data, header, success, fail }) {
      assert.ok(url.startsWith(base + '/'))
      request(url.slice(base.length), {
        method, headers: header, body: data === undefined ? undefined : JSON.stringify(data),
      }).then(async response => {
        const text = await response.text()
        success({ statusCode: response.status, data: text ? JSON.parse(text) : '' })
      }).catch(fail)
    },
  }, base)
}
async function data(query) {
  const result = await query
  assert.equal(result.error, null, JSON.stringify(result.error))
  return result.data
}
const a = client()
const b = client()
assert.equal((await request('/health')).status, 200)
assert.equal((await request('/data/items')).status, 401)
assert.equal((await request('/data/items', { headers: { authorization: 'Bearer invalid' } })).status, 401)
const login = (body, headers = json) => request('/auth/development', { method: 'POST', headers, body: JSON.stringify(body) })
assert.equal((await login({ account: 'administrator' })).status, 400)
assert.equal((await login({ account: 'a' }, { ...json, origin: 'https://example.invalid' })).status, 403)
await data(a.auth.signInDevelopment('a'))
await data(b.auth.signInDevelopment('b'))
const [member] = await data(a.database.from('members').select('id,household_id,households(name)'))
const [other] = await data(b.database.from('members').select('id,household_id'))
assert.notEqual(member.household_id, other.household_id)
assert.deepEqual(await data(b.database.from('members').select('id').eq('id', member.id)), [])

const name = 'Gateway fixture ' + randomUUID()
const intake = {
  p_request_id: randomUUID(),
  p_item: { household_id: member.household_id, name, category: 'medicine', unit: '瓶' },
  p_first_batch: { quantity: 4, unit: '瓶', expiry_date: '2030-12-31', status: 'active' },
}
const rpc = (method, args) => data(a.database.rpc(method, args))
const stored = await rpc('create_stock_atomic', intake)
assert.equal(stored.ok, true, JSON.stringify(stored))
assert.deepEqual(await rpc('create_stock_atomic', intake), stored)
const { item_id: itemId, batch_id: batchId } = stored
assert.deepEqual(await data(b.database.from('items').select('id').eq('id', itemId)), [])
assert.deepEqual(await data(b.database.from('batches').update({ quantity: 1 }).eq('id', batchId).select('id')), [])
const denied = await data(b.database.rpc('create_stock_atomic', { ...intake, p_request_id: randomUUID() }))
assert.equal(denied.ok, false)
const [updated] = await data(a.database.from('items').update({ name: name + ' edited' }).eq('id', itemId).select('name'))
assert.equal(updated.name, name + ' edited')
const [batch] = await data(a.database.from('batches').update({ quantity: 3 }).eq('id', batchId).eq('quantity', 4).select('id,quantity'))
assert.equal(Number(batch.quantity), 3)
assert.deepEqual(await data(a.database.from('batches').update({ quantity: 2 }).eq('id', batchId).eq('quantity', 4).select('id')), [])
await data(a.database.from('records').insert({
  household_id: member.household_id, batch_id: batchId, action: 'use',
  quantity: 1, owner_id: 'mi-local-a', owner_name: 'Local fixture',
}).select('id'))
assert.equal((await data(a.database.from('records').select('id').eq('batch_id', batchId).eq('action', 'use'))).length, 1)
assert.equal(await rpc('set_stock_deleted', { p_item_id: itemId, p_batch_id: null, p_deleted: true }), 'ok')
assert.equal((await data(a.database.from('items').select('is_deleted').eq('id', itemId)))[0].is_deleted, true)
assert.equal(await rpc('set_stock_deleted', { p_item_id: itemId, p_batch_id: null, p_deleted: false }), 'ok')
assert.equal((await data(a.database.from('items').select('is_deleted').eq('id', itemId)))[0].is_deleted, false)
console.log('PASS stock intake/retry, read/write household isolation, edit, batch consumption/CAS, activity, trash and restore')

const future = new Date(Math.ceil((Date.now() + 3600000) / 60000) * 60000).toISOString()
const overdue = new Date(Math.floor((Date.now() - 7200000) / 60000) * 60000).toISOString()
const schedule = {
  p_plan_id: null, p_request_id: randomUUID(), p_expected_updated_at: null,
  p_fields: {
    item_id: itemId, member_id: member.id, start_date: overdue.slice(0, 10), end_date: future.slice(0, 10),
    times: [overdue.slice(11, 16), future.slice(11, 16)], freq: 'daily', miss_threshold_minutes: 10,
  },
  p_rows: [{ scheduled_at: overdue }, { scheduled_at: future }],
}
const plan = await rpc('save_med_plan_atomic', schedule)
assert.equal(plan.ok, true, JSON.stringify(plan))
assert.deepEqual(await rpc('save_med_plan_atomic', schedule), plan)
const doses = () => data(a.database.from('medication_doses').select('id,status,confirmed_at').eq('plan_id', plan.plan_id).order('scheduled_at'))
const [pastDose, nextDose] = await doses()
assert.equal((await doses()).length, 2)
assert.equal(await rpc('transition_dose', { p_dose_id: nextDose.id, p_target_status: 'taken' }), 'ok')
const confirmed = (await doses()).find(dose => dose.id === nextDose.id)
assert.equal(confirmed.status, 'taken')
assert.ok(confirmed.confirmed_at)
assert.equal(await rpc('transition_dose', { p_dose_id: nextDose.id, p_target_status: 'taken' }), 'ok')
assert.deepEqual((await doses()).find(dose => dose.id === nextDose.id), confirmed)
assert.equal(await rpc('cancel_plan_atomic', { p_plan_id: plan.plan_id }), 'ok')
assert.equal((await data(a.database.from('medication_plans').select('status').eq('id', plan.plan_id)))[0].status, 'cancelled')
console.log('PASS medication plan/retry, dose confirmation/retry and plan cancellation')
if (process.argv.includes('--wait-for-scheduler')) {
  const deadline = Date.now() + 320000
  let missed = false
  while (!missed && Date.now() < deadline) {
    missed = (await doses()).some(dose => dose.id === pastDose.id && dose.status === 'missed')
    if (!missed) await wait(2500)
  }
  assert.equal(missed, true)
  console.log('PASS overdue dose transitioned by the scheduled worker')
}
console.log('Fixture item retained with ID', itemId)
