import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'

test('item medication course renders the end date or the medication page fallback', async () => {
  const plans = ['2026-12-31', null, undefined].map(end_date => ({ start_date: '2026-12-01', end_date }))
  const cloud = { database: { from(table) {
    return { select() { return this }, eq() {
      return table === 'members' ? { data: [] } : { order: () => ({ data: plans }) }
    } }
  } } }
  let page
  runInNewContext(readFileSync(new URL('../pages/item/item.js', import.meta.url), 'utf8'), {
    Page: value => { page = value }, require: () => ({ cloud, CATEGORIES: [] })
  })
  page.setData = patch => Object.assign(page.data, patch)
  await page.loadMedPlans(1, 1)
  assert.deepEqual(Array.from(page.data.medPlans, p => p.courseText), [
    '2026-12-01 至 2026-12-31', '2026-12-01 至 未设结束日期', '2026-12-01 至 未设结束日期'
  ])
})
