// V3.1 新增物品入口、极简多批次录入与双协议 AI 识图自检
// 运行：node scripts/verify-v31-intake.js
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const ROOT = path.join(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function loadItemForm({ rpc, vision, wxOverrides }) {
  let config
  const file = path.join(ROOT, 'pages/item-form/item-form.js')
  const wx = Object.assign({
    setNavigationBarTitle() {},
    showLoading() {},
    hideLoading() {},
    showToast() {},
    navigateBack() {},
    switchTab() {},
  }, wxOverrides || {})
  const sandbox = {
    Page: (c) => { config = c },
    getApp: () => ({
      globalData: { largeText: false },
      sessionVersion: 1,
      ensureSession: async () => ({ data: { user: { id: 'u1' } }, error: null }),
    }),
    getCurrentPages: () => [{}],
    wx,
    console,
    setTimeout,
    clearTimeout,
    require(reqPath) {
      if (reqPath === '../../utils/cloud') {
        return {
          cloud: {
            visionEnabled: true,
            database: {
              from() {
                return {
                  select() { return this },
                  eq() { return this },
                  is() { return this },
                  order() { return this },
                  limit() { return this },
                  then(resolve) { return resolve({ data: [{ household_id: 5, id: 10, name: '厨房' }], error: null }) },
                }
              },
              rpc: rpc || (async () => ({ data: { ok: true, item_id: 1, batch_id: 1, batch_ids: [1] }, error: null })),
            },
          },
        }
      }
      if (reqPath === '../../utils/vision') return vision || { recognizeFromImage: async () => ({ error: '' }) }
      if (reqPath === '../../utils/subscribe') return { askExpirySubscribe() {} }
      if (reqPath === '../../utils/request-id') return { makeRequestId: async () => '11111111-1111-4111-8111-111111111111' }
      if (reqPath === '../../utils/item-entry-options') return { getEntryOptions: () => ({ quantity: [], unit: [], spec: [] }), rememberEntryOptions() {} }
      if (reqPath === '../../utils/theme') return { applyPage() {} }
      return require(path.resolve(path.dirname(file), reqPath))
    },
  }
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file })
  const page = Object.assign({}, config, {
    data: JSON.parse(JSON.stringify(config.data)),
    setData(patch) { Object.assign(this.data, patch) },
  })
  return page
}

async function main() {
  // 1. 猫耳弹层三个入口顺序严格固定：手动录入（紫）→ 拍照识别（杏黄）→ 扫码录入（绿）
  const sheetWxml = read('components/add-item-sheet/add-item-sheet.wxml')
  const idxManual = sheetWxml.indexOf('手动录入')
  const idxPhoto = sheetWxml.indexOf('拍照识别')
  const idxScan = sheetWxml.indexOf('扫码录入')
  assert.ok(idxManual > 0 && idxPhoto > idxManual && idxScan > idxPhoto, '猫耳弹层入口必须严格按 手动录入 → 拍照识别 → 扫码录入 排列')
  assert.ok(sheetWxml.includes('home-brand-avatar.png'), '猫耳弹层应展示小咪银渐层 IP')
  assert.ok(sheetWxml.includes('ear-left') && sheetWxml.includes('ear-right'), '猫耳弹层应保留对称猫耳')

  // 2. 底部导航中央按钮改为「添加」并保留猫耳
  const tabWxml = read('custom-tab-bar/index.wxml')
  assert.ok(tabWxml.includes('>添加<'), '底部导航中央主按钮应显示「添加」')

  // 3. 多批次交互：继承单位与存放位置、不复制到期日期、自动折叠已完成批次、删除限制
  const rpcCalls = []
  const page = loadItemForm({
    rpc: async (name, args) => {
      rpcCalls.push({ name, args })
      return { data: { ok: true, item_id: 42, batch_id: 101, batch_ids: [101, 102] }, error: null }
    },
  })
  page.data.householdId = 5
  page.data.authState = 'ready'
  page.loadedSessionVersion = 1
  page.data.locations = [{ id: 10, name: '厨房' }]
  page.data.locationLabels = ['未指定', '厨房']
  page.backAfter = () => {}

  page.onNameInput({ detail: { value: '纯牛奶' } })
  page.onBatchQuantityInput({ currentTarget: { dataset: { index: 0 } }, detail: { value: '2' } })
  page.onBatchUnitInput({ currentTarget: { dataset: { index: 0 } }, detail: { value: '盒' } })
  page.onBatchExpiryChange({ currentTarget: { dataset: { index: 0 } }, detail: { value: '2026-12-20' } })
  page.onBatchLocationChange({ currentTarget: { dataset: { index: 0 } }, detail: { value: 1 } })

  // 添加第 2 批：第 1 批应自动折叠；第 2 批继承单位「盒」与位置 1，但不复制到期日
  page.onAddBatch()
  assert.equal(page.data.batches.length, 2)
  assert.equal(page.data.batches[0].expanded, false, '已完成的第 1 批应折叠为一行摘要')
  assert.match(page.data.batches[0].summary, /批次 1 · 2 盒 · 12月20日/)
  assert.equal(page.data.batches[1].expanded, true)
  assert.equal(page.data.batches[1].unit, '盒', '新批次应继承上一批单位')
  assert.equal(page.data.batches[1].locationIndex, 1, '新批次应继承上一批存放位置')
  assert.equal(page.data.batches[1].expiryDate, '', '新批次不得复制上一批到期日期')

  // 第 2 批设为「无到期日」
  page.onBatchQuantityInput({ currentTarget: { dataset: { index: 1 } }, detail: { value: '3' } })
  page.onBatchDateMode({ currentTarget: { dataset: { index: 1, mode: 'none' } } })
  assert.match(page.data.batches[1].summary, /无到期日/)

  // 一次性保存多批次走 create_stock_batches_atomic
  await page.onSaveTap()
  assert.equal(page.data.saveComplete, true)
  assert.equal(rpcCalls.length, 1)
  assert.equal(rpcCalls[0].name, 'create_stock_batches_atomic')
  assert.equal(rpcCalls[0].args.p_batches.length, 2)
  assert.equal(rpcCalls[0].args.p_batches[0].expiry_date, '2026-12-20')
  assert.equal(rpcCalls[0].args.p_batches[1].expiry_date, null)
  assert.equal(rpcCalls[0].args.p_batches[1].location_id, 10)

  // 4. 删除未保存批次 & 单批次不可删除
  const page2 = loadItemForm({})
  page2.onAddBatch()
  assert.equal(page2.data.batches.length, 2)
  page2.onRemoveBatch({ currentTarget: { dataset: { index: 1 } } })
  assert.equal(page2.data.batches.length, 1)
  page2.onRemoveBatch({ currentTarget: { dataset: { index: 0 } } })
  assert.equal(page2.data.batches.length, 1, '只剩一个批次时不得删除')

  // 5. 拍照识别未配置密钥时的优雅降级提示（保留手动输入）
  const toasts = []
  const page3 = loadItemForm({
    vision: {
      recognizeFromImage: async () => ({
        error: '拍照识别服务暂未接入密钥，请手动填写',
        code: 'VISION_NOT_CONFIGURED',
      }),
    },
    wxOverrides: { showToast: ({ title }) => toasts.push(title) },
  })
  page3.onNameInput({ detail: { value: '已有名称' } })
  await page3.onRecognize()
  assert.equal(page3.data.name, '已有名称', '识别失败不得清空已有手动输入')
  assert.equal(page3.data.recognizeBannerTone, 'warn')
  assert.equal(page3.data.recognizeBanner, '拍照识别暂不可用，请手动填写')
  assert.equal(page3.data.visionEnabled, false)
  assert.deepEqual(toasts, [], '已有横幅时不再用弹窗遮挡表单')
  const retryPage = loadItemForm({})
  retryPage.applyRecognizeResult({ code: 'VISION_TIMEOUT', error: '识别超时，请重试' })
  assert.equal(retryPage.data.visionEnabled, true, '临时超时允许重试')

  // 6. 后端双协议 AI 识图配置与清洗函数校验
  const visionServer = await import('../server/dist/vision.js')
  assert.equal(visionServer.readVisionConfig({}), null, '未配置环境变量时 readVisionConfig 应返回 null')
  const openaiCfg = visionServer.readVisionConfig({ MI_VISION_PROVIDER: 'openai', MI_VISION_API_KEY: 'sk-test' })
  assert.equal(openaiCfg.provider, 'openai')
  assert.equal(openaiCfg.model, 'qwen3.8-flash')
  assert.deepEqual(openaiCfg.allowedModels, ['qwen3.8-flash', 'qwen-vl-ocr'])
  assert.equal(visionServer.stripOcrCoordinates('436,628,73,325,87,纯牛奶\n12,34,56,78,0'), '纯牛奶')
  const geminiCfg = visionServer.readVisionConfig({ MI_VISION_PROVIDER: 'gemini', MI_VISION_API_KEY: 'AIza-test' })
  assert.equal(geminiCfg.provider, 'gemini')
  assert.equal(geminiCfg.model, 'gemini-2.5-flash')
  const cleaned = visionServer.sanitizeRecognized({
    name: '  蒙牛纯牛奶  ',
    category: 'food',
    brand: '蒙牛',
    spec: '250ml',
    unit: '盒',
    expiryDate: '2026-12-20',
    productionDate: '2099-01-01', // 未来生产日期应被拒绝
    shelfLifeDays: 180,
  })
  assert.equal(cleaned.name, '蒙牛纯牛奶')
  assert.equal(cleaned.expiryDate, '2026-12-20')
  assert.equal(cleaned.productionDate, null, '未来生产日期应被白名单清洗为 null')
  assert.equal(cleaned.shelfLifeDays, 180)

  console.log('PASS: V3.1 猫耳弹层顺序、极简多批次录入、无到期日、原子 RPC 与双协议 AI 识图降级全部通过')
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
