// Read-only read-back comparison for persistence recheck. Evidence only; no writes to the DB.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const base = 'http://127.0.0.1:3000'
const name = 'Criterion3-5be5e49d'
const root = __dirname
const before = JSON.parse(fs.readFileSync(path.join(root, 'snapshot-before.json'), 'utf8'))

async function login() {
  const r = await fetch(base + '/auth/development', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ account: 'a' }),
    signal: AbortSignal.timeout(5000),
  })
  const body = await r.json()
  assert.equal(r.status, 200, 'dev login status')
  assert.equal(body.user.id, 'mi-local-a', 'synthetic account A')
  return body.accessToken
}

async function get(token, table, query) {
  const url = new URL(base + '/data/' + table)
  url.search = new URLSearchParams(query)
  const r = await fetch(url, {
    headers: { authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(5000),
  })
  const rows = await r.json()
  assert.equal(r.status, 200, table + ' read status: ' + JSON.stringify(rows))
  assert.ok(Array.isArray(rows), table + ' rows array')
  return rows
}

function normalize(row) {
  for (const key of ['id', 'item_id', 'household_id', 'member_id']) {
    if (key in row) row[key] = String(row[key])
  }
  return row
}

async function snapshot(token) {
  const items = await get(token, 'items', {
    name: 'eq.' + name,
    select: 'id,household_id,name,category,unit,is_deleted,created_at',
    order: 'id.asc',
  })
  assert.equal(items.length, 1, 'exactly one item with the exact name')
  const item = normalize(items[0])
  assert.equal(item.name, name)
  const batches = await get(token, 'batches', {
    item_id: 'eq.' + item.id,
    select: 'id,item_id,household_id,quantity,unit,expiry_date,status,is_deleted,created_at',
    order: 'id.asc',
  })
  const plans = await get(token, 'medication_plans', {
    item_id: 'eq.' + item.id,
    select: 'id,item_id,household_id,member_id,times,freq,start_date,end_date,status,miss_threshold_minutes,created_at',
    order: 'id.asc',
  })
  assert.equal(batches.length, 1, 'exactly one first batch')
  assert.equal(plans.length, 1, 'exactly one linked plan')
  const batch = normalize(batches[0])
  const plan = normalize(plans[0])
  batch.quantity = Number(batch.quantity)
  plan.miss_threshold_minutes = Number(plan.miss_threshold_minutes)
  return { item, batch, plan }
}

function compareField(label, pathName, a, b, diffs, lines) {
  const equal = JSON.stringify(a) === JSON.stringify(b)
  lines.push(`${label}.${pathName}: ${equal ? 'MATCH' : 'DIFF'} before=${JSON.stringify(a)} after=${JSON.stringify(b)}`)
  if (!equal) diffs.push(`${label}.${pathName}`)
}

async function main() {
  const token = await login()
  const after = await snapshot(token)
  fs.writeFileSync(path.join(root, 'snapshot-after.json'), JSON.stringify(after, null, 2) + '\n')

  const lines = []
  const diffs = []
  lines.push('=== read-back field-by-field comparison (before vs after restart) ===')
  lines.push('capturedLocal=' + new Date().toISOString())
  lines.push('source: before = %TEMP%/mi-criterion3-5be5e49d/evidence/snapshot-before.json (copied into this dir)')
  lines.push('source: after  = GET http://127.0.0.1:3000/data/{items,batches,medication_plans} via synthetic account A')
  lines.push('')
  for (const section of ['item', 'batch', 'plan']) {
    const b = before[section]
    const a = after[section]
    assert.ok(b && a, section + ' present')
    assert.equal(String(b.id), String(a.id), section + ' id')
    lines.push(`[${section}] id=${a.id}`)
    for (const key of Object.keys(b)) {
      if (key === 'id') continue
      compareField(section, key, b[key], a[key], diffs, lines)
    }
  }
  lines.push('')
  lines.push('IDs: item=' + after.item.id + ' batch=' + after.batch.id + ' plan=' + after.plan.id)
  lines.push('DIFF COUNT=' + diffs.length)
  if (diffs.length) lines.push('DIFF FIELDS=' + diffs.join(','))
  lines.push('RESULT=' + (diffs.length ? 'MISMATCH' : 'ALL FIELDS MATCH'))
  fs.writeFileSync(path.join(root, 'step3-readback-compare.txt'), lines.join('\n') + '\n')
  lines.forEach((line) => console.log(line))
  if (diffs.length) process.exitCode = 1
}

main().catch((error) => {
  console.error('FAILED: ' + error.message)
  process.exitCode = 1
})
