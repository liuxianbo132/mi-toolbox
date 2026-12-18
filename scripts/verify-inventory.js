const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { parseOptionalDaysOrCount } = require('../utils/inventory-fields')
const { createTableAccess } = require('../utils/workbuddy-data-access')
const { addStockQuantity, stockQuantity } = require('../utils/stock-quantity')
const { makeRequestId } = require('../utils/request-id')
const { getEntryOptions, rememberEntryOptions } = require('../utils/item-entry-options')

function loadPage(name, app, responses, mocks = {}) {
  let definition
  const file = path.join(__dirname, '..', 'pages', name, name + '.js')
  const requests = []
  const cloud = { database: {
    from(table) {
      const entry = { table, filters: [] }
      const read = () => {
        requests.push(entry)
        return Promise.resolve(responses[table](entry))
      }
      const builder = {
        select() { return builder },
        eq(field, value) { entry.filters.push([field, value]); return builder },
        is(field, value) { entry.filters.push([field, value]); return builder },
        update(value) { entry.update = value; return builder },
        order() { return builder },
        range() { return read() },
        limit() { return read() },
        then(resolve, reject) { return read().then(resolve, reject) },
      }
      return builder
    },
    rpc: mocks.rpc,
  } }
  const nativeRequire = createRequire(file)
  const sandbox = {
    Page: (page) => { definition = page },
    getApp: () => app,
    wx: mocks.wx || {},
    setTimeout: mocks.setTimeout || setTimeout,
    clearTimeout: mocks.clearTimeout || clearTimeout,
    require: (module) => {
      if (module === '../../utils/cloud') return { cloud }
      if (Object.hasOwn(mocks, module)) return typeof mocks[module] === 'function' ? mocks[module](cloud) : mocks[module]
      return nativeRequire(module)
    },
  }
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file })
  const history = []
  const page = Object.assign(definition, {
    setData(values, complete) {
      Object.assign(this.data, values)
      history.push(this.data.authState || this.data.status)
      if (complete) complete()
    },
  })
  return { page, requests, history }
}

function success(data) { return { data, error: null } }
function flush() { return new Promise((resolve) => setImmediate(resolve)) }

function testEntryOptions() {
  const storage = new Map()
  global.wx = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
  }
  try {
    rememberEntryOptions('first-user', 'food', { quantity: '2.5', unit: '小罐', spec: '175 mL' })
    rememberEntryOptions('first-user', 'food', { quantity: '0', spec: '175 mL' })
    const food = getEntryOptions('first-user', 'food')
    assert.equal(food.quantity[0], '2.5')
    assert.ok(!food.quantity.includes('0'))
    assert.equal(food.unit[0], '小罐')
    assert.equal(food.spec[0], '175 mL')
    assert.equal(food.spec.filter((value) => value === '175 mL').length, 1)
    assert.ok(!getEntryOptions('first-user', 'medicine').spec.includes('175 mL'))
    assert.ok(!getEntryOptions('second-user', 'food').unit.includes('小罐'))
    assert.ok(!getEntryOptions('', 'food').unit.includes('小罐'))
  } finally {
    delete global.wx
  }
}

async function testVisionForm(app) {
  const module = { exports: {} }
  let cancelled = false
  let modelCalls = 0
  let response = '{"name":"测试牛奶","category":"food","shelfLifeDays":30,"productionDate":"2024-02-29"}'
  const wx = {
    chooseMedia({ success, fail }) {
      if (cancelled) fail()
      else success({ tempFiles: [{ tempFilePath: 'fixture.jpg' }] })
    },
    getFileSystemManager: () => ({
      readFile({ filePath, encoding, success }) {
        assert.equal(filePath, 'fixture.jpg')
        assert.equal(encoding, 'base64')
        success({ data: 'YWJj' })
      },
    }),
  }
  const cloud = { llm: { chat: { completions: {
    async *create(request) {
      modelCalls++
      assert.equal(request.stream, true)
      assert.equal(request.messages[0].content[1].image_url.url, 'data:image/jpeg;base64,YWJj')
      for (const content of [response.slice(0, 20), response.slice(20)]) {
        yield { choices: [{ delta: { content } }] }
      }
    },
  } } } }
  const visionFile = path.join(__dirname, '..', 'utils', 'vision.js')
  vm.runInNewContext(fs.readFileSync(visionFile, 'utf8'), {
    module, wx, require: () => ({ cloud }), setTimeout() {},
  }, { filename: visionFile })

  const toasts = []
  const batches = []
  const { page } = loadPage('item-form', app, {}, {
    '../../utils/vision': module.exports,
    wx: { showLoading() {}, hideLoading() {}, showToast: ({ title }) => toasts.push(title) },
  })
  page.selectComponent = () => ({ applyRecognized: (batch) => batches.push(batch) })
  page.setData({ name: '手填名称', unit: '盒', spec: '250 mL' })
  await page.onRecognize()
  assert.equal(page.data.recognizing, false)
  assert.equal(page.data.name, '测试牛奶')
  assert.equal(batches[0].productionDate, '2024-02-29')
  assert.equal(batches[0].shelfLifeDays, 30)
  assert.equal(page.data.unit, '盒')
  assert.equal(page.data.spec, '250 mL')

  response = '{"category":"unknown","shelfLifeDays":-1,"productionDate":"2023-02-29"}'
  await page.onRecognize()
  assert.equal(batches[1].productionDate, null)
  assert.equal(batches[1].shelfLifeDays, null)
  assert.equal(toasts.at(-1), '未识别到信息，请手动填写')
  response = 'not-json'
  await page.onRecognize()
  assert.match(page.data.recognizeBanner, /无法解析/)
  assert.equal(page.data.name, '测试牛奶')
  assert.equal(batches.length, 2)
  cancelled = true
  await page.onRecognize()
  assert.equal(modelCalls, 3)
  assert.equal(toasts.length, 2)
  assert.equal(page.data.recognizing, false)
}

async function main() {
  const app = { globalData: {}, ensureSession: async () => success({ user: { id: 'user-1' } }) }
  testEntryOptions()
  await testVisionForm(app)
  let allergyOffline = true
  const allergyDetail = loadPage('item', app, {
    drug_allergy_links: () => success([{ id: 1, allergen: 'fixture', kind: 'forbidden' }]),
    members: () => success([{ id: 8 }]),
    allergies: () => {
      if (allergyOffline) throw new Error('Network offline')
      return success([{ allergen: 'fixture' }])
    },
  }, { '../../utils/data-access': {} }).page
  await allergyDetail.loadAllergyInfo(1, 5)
  assert.equal(allergyDetail.data.allergyState, 'error')
  assert.ok(allergyDetail.data.allergyError)
  allergyOffline = false
  await allergyDetail.loadAllergyInfo(1, 5)
  assert.equal(allergyDetail.data.allergyState, 'ready')
  assert.equal(allergyDetail.data.hitsWorst, 'forbidden')
  let resolveMembers
  const members = new Promise((resolve) => { resolveMembers = resolve })
  const items = [{ id: 1, name: '测试牛奶', category: 'food', unit: '盒', low_stock_threshold: 2, pao_days: 3 }]
  const batches = [{ item_id: 1, quantity: '2', unit: '盒', expiry_date: '2030-03-01', opened_at: '2030-01-01T12:00:00', location_id: 9 }]
  app.globalData.pendingInventoryFilter = { householdId: '5', filter: 'low' }
  const inventory = loadPage('inventory', app, {
    members: () => members,
    items: () => success(items),
    batches: () => success(batches),
    locations: () => success([{ id: 9, name: '冰箱' }]),
  })
  const load = inventory.page.restore()
  await flush()
  assert.equal(inventory.page.data.authState, 'household-loading')
  resolveMembers(success([{ household_id: 5 }]))
  await load
  assert.equal(inventory.history.includes('no-household'), false)
  assert.equal(inventory.requests.filter((request) => request.table === 'members').length, 1)
  assert.equal(inventory.page.data.stockFilter, 'low')
  assert.equal(inventory.page.data.resultCount, 1)
  assert.equal(inventory.page.data.visibleItems[0].earliestExpiry, '2030-01-03')
  inventory.page.applyFilters({ locationIndex: 1 })
  assert.equal(inventory.page.data.resultCount, 1)
  inventory.page.applyFilters({ locationIndex: 0 })
  assert.equal(app.globalData.pendingInventoryFilter, null)
  batches.push({ item_id: 1, quantity: 1, unit: '袋', expiry_date: '2030-03-01' })
  await inventory.page.restore()
  assert.equal(inventory.page.data.quantitiesUnknown, true)
  assert.equal(inventory.page.data.resultCount, 0)
  inventory.page.clearInventoryFilters()
  assert.equal(inventory.page.data.visibleItems[0].stockText, '数量待核对')

  const expiryDate = (offset) => {
    const day = new Date()
    day.setDate(day.getDate() + offset)
    return require('../utils/date').toDateOnly(day)
  }
  batches.push(
    { item_id: 1, quantity: 1, unit: '盒', expiry_date: expiryDate(-2) },
    { item_id: 1, quantity: 1, unit: '盒', expiry_date: expiryDate(3) },
    { item_id: 1, quantity: 1, unit: '盒', expiry_date: expiryDate(30) },
  )
  for (const [filter, offset] of [['expired', -2], ['soon', 3], ['safe', 30], ['urgent', -2]]) {
    app.globalData.pendingInventoryFilter = { householdId: '5', filter }
    await inventory.page.restore()
    assert.equal(inventory.page.data.expiryFilter, filter)
    assert.equal(inventory.page.data.resultCount, 1)
    assert.equal(inventory.page.data.visibleItems[0].earliestExpiry, expiryDate(offset))
    assert.equal(app.globalData.pendingInventoryFilter, null)
  }
  inventory.page.clearInventoryFilters()
  app.globalData.pendingInventoryFilter = { householdId: '6', filter: 'expired' }
  await inventory.page.restore()
  assert.equal(inventory.page.data.expiryFilter, '')
  assert.equal(inventory.page.data.statusTabs.find((tab) => tab.key === 'expired').count, 1)
  inventory.page.applyFilters({ locationIndex: 1, expiryFilter: 'expired' })
  assert.equal(inventory.page.data.resultCount, 0)
  assert.equal(inventory.page.data.statusTabs.find((tab) => tab.key === 'expired').count, 0)
  inventory.page.applyFilters({ locationIndex: 0, expiryFilter: '' })
  items.push({ id: 2, name: '猫咪湿粮罐头', barcode: '123400', category: 'food', unit: '盒' })
  await inventory.page.restore()
  const requestCount = inventory.requests.length
  const petIndex = inventory.page.data.categoryOptions.findIndex((category) => category.value === 'pet')
  inventory.page.selectCategory({ currentTarget: { dataset: { index: petIndex } } })
  inventory.page.onSearchInput({ detail: { value: '3400' } })
  inventory.page.submitSearch()
  assert.equal(inventory.page.data.visibleItems[0].id, 2)
  assert.equal(inventory.page.data.statusTabs[0].count, 1)
  assert.equal(inventory.requests.length, requestCount)
  inventory.page.clearInventoryFilters()

  const stock = new Map()
  addStockQuantity(stock, { item_id: 7, quantity: 1.5, unit: ' 盒 ' })
  addStockQuantity(stock, { item_id: '7', quantity: '2.5', unit: '盒' })
  assert.deepEqual(stockQuantity(stock, { id: 7 }), { quantity: 4, unit: '盒' })
  assert.equal(stockQuantity(stock, { id: 7, unit: '袋' }).quantity, null)
  assert.equal(stockQuantity(stock, { id: 8, unit: '袋' }).quantity, 0)
  addStockQuantity(stock, { item_id: 7, quantity: 1 })
  assert.equal(stockQuantity(stock, { id: 7 }).quantity, null)

  const failed = loadPage('inventory', app, { members: () => ({ data: null, error: Error('网络不可用') }) })
  await failed.page.restore()
  assert.equal(failed.page.data.authState, 'error')
  const upgrade = loadPage('inventory', app, { members: () => ({ data: null, error: { code: '42703', message: 'members.left_at' } }) })
  await upgrade.page.restore()
  assert.equal(upgrade.page.data.authState, 'error')
  assert.equal(upgrade.page.data.loadError, '库存服务版本尚未同步，请稍后重试')
  const missing = loadPage('inventory', app, { members: () => success([]) })
  await missing.page.restore()
  assert.equal(missing.page.data.authState, 'no-household')

  let resolveOld
  let membershipChecks = 0
  const oldRead = new Promise((resolve) => { resolveOld = resolve })
  const stale = loadPage('inventory', app, {
    members: () => ++membershipChecks === 1 ? oldRead : success([]),
  })
  const first = stale.page.restore()
  await flush()
  await stale.page.restore()
  resolveOld(success([{ household_id: 5 }]))
  await first
  assert.equal(stale.page.data.authState, 'no-household')
  assert.equal(stale.requests.length, 2)

  let scanResult
  let scanTimer
  let redirectUrl
  let scanItems = [{ id: 7, name: '牛奶' }]
  const scan = loadPage('scan', app, {
    members: () => success([{ household_id: 5 }]),
    items: () => success(scanItems),
  }, {
    wx: {
      scanCode: (options) => { scanResult = options },
      redirectTo: ({ url }) => { redirectUrl = url },
    },
    setTimeout: (callback) => { scanTimer = callback },
    clearTimeout() {},
  })
  await scan.page.startScan()
  assert.equal(scan.page.data.status, 'scanning')
  scanTimer()
  assert.equal(scan.page.data.status, 'waiting')
  scan.page.goManual()
  scanResult.success({ result: 'late barcode' })
  assert.equal(redirectUrl, '/pages/item-form/item-form')
  assert.equal(scan.requests.length, 1)

  await scan.page.startScan()
  await scan.page.handleCode('00123', 5, scan.page.scanAttempt)
  assert.equal(scan.page.data.status, 'found')
  scan.page.openFoundItem({ currentTarget: { dataset: { action: 'add' } } })
  assert.equal(redirectUrl, '/pages/item/item?id=7&action=add')
  scanItems = []
  await scan.page.startScan()
  await scan.page.handleCode('00123', 5, scan.page.scanAttempt)
  assert.equal(scan.page.data.status, 'not-found')
  scan.page.goManual()
  assert.equal(redirectUrl, '/pages/item-form/item-form?barcode=00123')
  scan.page.handleScanFail({ errMsg: 'scanCode:fail cancel' })
  assert.equal(scan.page.data.status, 'idle')
  scan.page.handleScanFail({ errMsg: 'scanCode:fail auth deny' })
  assert.equal(scan.page.data.status, 'error')
  assert.match(scan.page.data.errorText, /相机权限/)

  const itemFields = ['id', 'household_id', 'name', 'category', 'unit', 'brand', 'spec', 'pao_days', 'low_stock_threshold', 'is_deleted']
  let savedItem = { id: 7, household_id: 5, name: '燕麦', category: 'food', unit: '袋',
    brand: '原品牌', spec: '200g', pao_days: 3, low_stock_threshold: 2, is_deleted: false }
  const itemPage = () => loadPage('item', app, {
    items: (request) => {
      if (!request.filters.every(([key, value]) => savedItem[key] === value)) return success([])
      if (request.update) savedItem = { ...savedItem, ...request.update }
      return success([{ ...savedItem }])
    },
    batches: () => success([]),
    locations: () => success([]),
  }, {
    wx: { showToast() {} },
    '../../utils/data-access': (cloud) => ({
      itemsAccess: createTableAccess(cloud, { table: 'items', columns: itemFields }),
    }),
  }).page
  const editPage = itemPage()
  editPage.onLoad({ id: 7 })
  await editPage.loadAll()
  editPage.startEdit()
  assert.equal(editPage.data.editBrand, '原品牌')
  assert.equal(editPage.data.editLowStockThreshold, '2')
  editPage.onEditName({ detail: { value: '全麦燕麦' } })
  editPage.onEditBrand({ detail: { value: '新版品牌' } })
  editPage.onEditSpec({ detail: { value: '400g' } })
  await editPage.saveEdit()
  const reopenedPage = itemPage()
  reopenedPage.onLoad({ id: 7 })
  await reopenedPage.loadAll()
  reopenedPage.startEdit()
  assert.equal(reopenedPage.data.editName, '全麦燕麦')
  assert.equal(reopenedPage.data.editBrand, '新版品牌')
  assert.equal(reopenedPage.data.editSpec, '400g')

  const transitions = []
  const detail = loadPage('item', app, { batches: () => success([{ id: 2, quantity: 3 }]) }, {
    wx: { showToast() {} },
    '../../utils/data-access': (cloud) => ({
      batchesAccess: createTableAccess(cloud, {
        table: 'batches', columns: ['id', 'item_id', 'household_id', 'quantity', 'unit', 'location_id', 'status', 'opened_at', 'is_deleted'],
      }),
      logRecord: (record) => { transitions.push(record) },
    }),
  })
  detail.page.data.item = { id: 1, household_id: 5, name: '测试牛奶' }
  detail.page.loadAll = async () => {}
  await detail.page.doMarkOpened(2)
  assert.ok(detail.requests[0].filters.some(([field, value]) => field === 'opened_at' && value === null))
  assert.ok(detail.requests[0].filters.some(([field, value]) => field === 'status' && value === 'active'))
  assert.equal(transitions[0].quantity, 3)
  await detail.page.updateActiveBatch(2, 'use', { quantity: 2 }, { quantity: 3, unit: '盒' }, 1)
  assert.equal(detail.requests[1].update.quantity, 2)
  assert.ok(detail.requests[1].filters.some(([field, value]) => field === 'quantity' && value === 3))
  assert.ok(detail.requests[1].filters.some(([field, value]) => field === 'unit' && value === '盒'))
  assert.equal(transitions[1].quantity, 1)
  await detail.page.updateActiveBatch(2, 'relocate', { location_id: 9 }, { location_id: null })
  assert.equal(detail.requests[2].update.location_id, 9)
  assert.ok(detail.requests[2].filters.some(([field, value]) => field === 'location_id' && value === null))
  assert.equal(transitions[2].quantity, null)

  global.wx = { getRandomValues: ({ length, success }) => success({ randomValues: new ArrayBuffer(length) }) }
  const requestId = await makeRequestId()
  assert.equal(requestId, '00000000-0000-4000-8000-000000000000')
  global.wx = {}
  await assert.rejects(makeRequestId(), /Random source unavailable/)

  const saves = []
  let requestsCreated = 0
  let subscriptions = 0
  const form = loadPage('item-form', app, {}, {
    wx: { showToast() {} },
    rpc: async (name, payload) => {
      assert.equal(name, 'create_stock_atomic')
      saves.push(payload)
      if (saves.length === 1) throw Error('network timeout')
      return success({ ok: true, item_id: 4, batch_id: 6 })
    },
    '../../utils/vision': {},
    '../../utils/subscribe': { askExpirySubscribe() { subscriptions++ } },
    '../../utils/request-id': { makeRequestId: async () => { requestsCreated++; return requestId } },
  })
  form.page.data.householdId = 5
  form.page.data.authState = 'ready'
  form.page.data.name = '测试物品'
  form.page.selectComponent = () => ({ getValues: () => success({ quantity: 1, unit: '盒' }) })
  form.page.backAfter = () => {}
  await form.page.onSaveTap()
  assert.equal(form.page.data.saveUnknown, true)
  assert.equal(form.page.data.saveComplete, false)
  form.page.data.name = '意外修改'
  await form.page.onSaveTap()
  await form.page.onSaveTap()
  assert.equal(form.page.data.saveComplete, true)
  assert.equal(requestsCreated, 1)
  assert.equal(saves.length, 2)
  assert.equal(saves[0], saves[1])
  assert.equal(saves[1].p_item.name, '测试物品')
  assert.equal(saves[1].p_first_batch.quantity, 1)
  assert.equal(saves[1].p_first_batch.item_id, undefined)
  assert.equal(subscriptions, 1)
  assert.equal(form.requests.length, 0)

  const rejections = []
  const rejected = loadPage('item-form', app, {}, {
    rpc: async (_, payload) => { rejections.push(payload); return success({ ok: false, error: 'invalid_stock' }) },
    '../../utils/vision': {},
    '../../utils/subscribe': {},
    '../../utils/request-id': { makeRequestId: async () => 'request-' + ++requestsCreated },
  })
  rejected.page.data.householdId = 5
  rejected.page.data.authState = 'ready'
  rejected.page.data.name = '待修正物品'
  rejected.page.selectComponent = form.page.selectComponent
  await rejected.page.onSaveTap()
  assert.equal(rejected.page.data.saveUnknown, false)
  assert.match(rejected.page.data.saveError, /首个批次/)
  rejected.page.data.name = '已修正物品'
  await rejected.page.onSaveTap()
  assert.notEqual(rejections[0].p_request_id, rejections[1].p_request_id)
  assert.equal(rejections[1].p_item.name, '已修正物品')

  assert.equal(parseOptionalDaysOrCount('', 3650), 0)
  assert.equal(parseOptionalDaysOrCount('3650', 3650), 3650)
  assert.equal(parseOptionalDaysOrCount('3651', 3650), null)
  assert.equal(parseOptionalDaysOrCount('2.5', 3650), null)
  assert.equal(parseOptionalDaysOrCount('-1', 3650), null)
  console.log('库存回归通过：家庭加载、过期响应、待补货入口、开封日期、混合单位、扫码兜底、拍照识别回填与退路、批次条件写入与原子录入重试')
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
