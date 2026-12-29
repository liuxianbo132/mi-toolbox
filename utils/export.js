// 家庭数据导出：只读查询 8 张表，产出完整 JSON 快照与 items CSV，并写入本机后转发给微信
// 注意：小程序无 Node fs / fetch，文件走 wx.getFileSystemManager()；模块只导出纯函数，不持有页面状态
const { cloud } = require('./cloud')
const { isMissingAllergyCategory } = require('./allergy')
const { toDateOnly, effectiveExpiry, urgencyLevel } = require('./date')
const { CATEGORIES, categoryLabel } = require('./constants')
const { addStockQuantity, stockQuantity } = require('./stock-quantity')

// 各表列清单对齐 sql/02-base-schema.sql、03-m2-schema.sql（只读导出，不写库，无需过 data-access 白名单）
const TABLES = [
  {
    key: 'items',
    table: 'items',
    max: 1000,
    columns: 'id,household_id,name,barcode,category,brand,spec,unit,shelf_life_days,pao_days,low_stock_threshold,remark,visibility,created_at,is_deleted,deleted_at',
  },
  {
    key: 'batches',
    table: 'batches',
    max: 3000,
    columns: 'id,household_id,item_id,production_date,expiry_date,quantity,unit,location_id,status,opened_at,price,source,owner_id,owner_name,created_at,is_deleted,deleted_at',
  },
  {
    key: 'locations',
    table: 'locations',
    max: 200,
    columns: 'id,household_id,name,kind,created_at',
  },
  {
    key: 'records',
    table: 'records',
    max: 5000,
    columns: 'id,household_id,batch_id,action,quantity,note,owner_id,owner_name,created_at',
  },
  {
    key: 'medication_plans',
    table: 'medication_plans',
    max: 200,
    columns: 'id,household_id,item_id,member_id,times,freq,start_date,end_date,miss_threshold_minutes,status,created_at',
    optionalColumns: 'spec,dose_amount,dose_unit',
  },
  {
    key: 'medication_doses',
    table: 'medication_doses',
    max: 5000,
    columns: 'id,household_id,plan_id,scheduled_at,confirmed_at,status,created_at',
  },
  {
    key: 'allergies',
    table: 'allergies',
    max: 200,
    columns: 'id,member_id,household_id,allergen,created_at',
  },
  {
    key: 'drug_allergy_links',
    table: 'drug_allergy_links',
    max: 200,
    columns: 'id,household_id,item_id,allergen,kind,created_at',
  },
]

const ITEM_CSV_COLUMNS = [
  'id',
  'name',
  'category',
  'unit',
  'brand',
  'spec',
  'barcode',
  'low_stock_threshold',
  'visibility',
  'created_at',
]

const MEMBER_SUMMARY_TABLE = {
  key: 'members',
  table: 'members',
  max: 200,
  columns: 'id,household_id,nickname,left_at',
}

const FREQ_LABELS = {
  daily: '每天',
  alternate_day: '隔天',
}

const PLAN_STATUS_LABELS = {
  active: '进行中',
  finished: '已结束',
  cancelled: '已取消',
}

const PAGE_SIZE = 500

// 多读取一条以区分刚好达到上限与数据未导出完整。
async function fetchTable(def, hid) {
  const pageSize = Math.min(PAGE_SIZE, def.max)
  const rows = []
  for (let from = 0; from <= def.max; from += pageSize) {
    const to = Math.min(from + pageSize - 1, def.max)
    const read = (columns) => cloud.database
      .from(def.table)
      .select(columns)
      .eq('household_id', hid)
      .order('id', { ascending: true })
      .range(from, to)
    let res = await read(
      def.key === 'allergies'
        ? def.columns + ',category'
        : def.optionalColumns
          ? def.columns + ',' + def.optionalColumns
          : def.columns
    )
    if ((def.key === 'allergies' || def.optionalColumns) && isMissingAllergyCategory(res?.error)) {
      res = await read(def.columns)
    }
    if (res && res.error) {
      throw new Error((res.error && res.error.message) || ('读取 ' + def.table + ' 失败'))
    }
    const page = (res && res.data) || []
    rows.push.apply(rows, page)
    if (rows.length > def.max) {
      throw new Error('当前数据超过单次导出上限，未生成备份')
    }
    if (page.length < to - from + 1) break
  }
  return rows
}

function cellText(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch (e) {
      return String(value)
    }
  }
  return String(value)
}

// CSV 转义：含逗号、双引号或换行时整字段双引号包裹，内部双引号双写
function csvCell(value) {
  let text = cellText(value)
  if (typeof value === 'string' && /^[\t\r\n]|^\s*[=+@-]/.test(text)) {
    text = "'" + text
  }
  if (text.indexOf(',') >= 0 || text.indexOf('"') >= 0 || text.indexOf('\n') >= 0 || text.indexOf('\r') >= 0) {
    return '"' + text.replace(/"/g, '""') + '"'
  }
  return text
}

// items CSV：表头固定列序，行分隔 CRLF，整体前置 UTF-8 BOM 供 Excel 识别中文
function buildItemsCsv(items) {
  const lines = [ITEM_CSV_COLUMNS.join(',')]
  ;(items || []).forEach(function (row) {
    const cells = ITEM_CSV_COLUMNS.map(function (col) {
      return csvCell(row ? row[col] : '')
    })
    lines.push(cells.join(','))
  })
  return '\uFEFF' + lines.join('\r\n')
}

// Markdown 单元格/行内文本转义：清洗换行并转义表格与语法特殊字符，防止破表或 HTML 注入
function escapeMdCell(value) {
  const text = cellText(value)
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return '—'
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/`/g, '\\`')
    .replace(/\*/g, '\\*')
    .replace(/_/g, '\\_')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function daysBetweenIso(targetIso, todayIso) {
  if (!targetIso) return 9999
  const a = new Date(String(targetIso).replace(/-/g, '/'))
  const b = new Date(String(todayIso).replace(/-/g, '/'))
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return 9999
  const da = new Date(a.getFullYear(), a.getMonth(), a.getDate())
  const db = new Date(b.getFullYear(), b.getMonth(), b.getDate())
  return Math.round((da - db) / 86400000)
}

function formatQty(quantity, unit) {
  if (quantity === null || quantity === undefined) return '数量待核对'
  if (Number(quantity) === 0) return '已用完'
  const u = unit ? String(unit).trim() : ''
  return u ? String(quantity) + ' ' + u : String(quantity)
}

function buildFamilyMarkdown(snapshot, options) {
  const opts = options || {}
  const now = opts.now instanceof Date && !isNaN(opts.now.getTime()) ? opts.now : new Date()
  const todayIso = toDateOnly(now)
  const items = Array.isArray(snapshot && snapshot.items) ? snapshot.items : []
  const batches = Array.isArray(snapshot && snapshot.batches) ? snapshot.batches : []
  const locations = Array.isArray(snapshot && snapshot.locations) ? snapshot.locations : []
  const plans = Array.isArray(snapshot && snapshot.medication_plans) ? snapshot.medication_plans : []
  const members = Array.isArray(snapshot && snapshot.members) ? snapshot.members : []

  const allItemsById = new Map()
  const activeItems = []
  items.forEach(function (item) {
    if (!item) return
    allItemsById.set(String(item.id), item)
    if (!item.is_deleted) activeItems.push(item)
  })

  const locationsById = new Map()
  locations.forEach(function (loc) {
    if (loc && loc.id !== undefined && loc.id !== null) {
      locationsById.set(String(loc.id), String(loc.name || '').trim() || '未命名位置')
    }
  })

  const membersById = new Map()
  members.forEach(function (m) {
    if (m && m.id !== undefined && m.id !== null) {
      membersById.set(String(m.id), String(m.nickname || '').trim() || '家庭成员')
    }
  })

  const activeBatches = []
  const batchesByItem = new Map()
  const stockTotals = new Map()
  const expiredRows = []
  const soonRows = []

  batches.forEach(function (batch) {
    if (!batch || batch.is_deleted || batch.status !== 'active') return
    const item = allItemsById.get(String(batch.item_id))
    if (!item || item.is_deleted) return
    const expiry = effectiveExpiry(batch.expiry_date, batch.opened_at, item.pao_days)
    const locName = batch.location_id != null && locationsById.has(String(batch.location_id))
      ? locationsById.get(String(batch.location_id))
      : '未指定位置'
    const entry = {
      batch: batch,
      item: item,
      expiry: expiry || '',
      locName: locName,
    }
    activeBatches.push(entry)
    const itemKey = String(item.id)
    if (!batchesByItem.has(itemKey)) batchesByItem.set(itemKey, [])
    batchesByItem.get(itemKey).push(entry)
    addStockQuantity(stockTotals, batch)

    if (expiry) {
      const days = daysBetweenIso(expiry, todayIso)
      const thresholds = item.category === 'medicine' ? { danger: 7, warn: 90 } : { danger: 3, warn: 7 }
      const level = urgencyLevel(days, thresholds)
      if (level === 'expired') {
        expiredRows.push({
          name: item.name,
          category: categoryLabel(item.category),
          qty: formatQty(batch.quantity, batch.unit || item.unit),
          locName: locName,
          expiry: expiry,
          days: days,
          statusText: '已过期 ' + Math.abs(days) + ' 天',
        })
      } else if (level === 'danger' || level === 'warn') {
        soonRows.push({
          name: item.name,
          category: categoryLabel(item.category),
          qty: formatQty(batch.quantity, batch.unit || item.unit),
          locName: locName,
          expiry: expiry,
          days: days,
          level: level,
          statusText: days === 0 ? '今天到期' : days + ' 天后到期',
        })
      }
    }
  })

  expiredRows.sort(function (a, b) { return a.days - b.days })
  soonRows.sort(function (a, b) {
    const pa = a.level === 'danger' ? 0 : 1
    const pb = b.level === 'danger' ? 0 : 1
    return pa - pb || a.days - b.days
  })

  const activePlans = []
  let historyPlanCount = 0
  plans.forEach(function (plan) {
    if (!plan) return
    if (plan.status !== 'active') {
      historyPlanCount++
      return
    }
    const item = allItemsById.get(String(plan.item_id))
    const memberName = membersById.get(String(plan.member_id)) || '家庭成员'
    const dosageParts = [
      plan.spec ? String(plan.spec).trim() : '',
      plan.dose_amount ? String(plan.dose_amount) + String(plan.dose_unit || '') : '',
    ].filter(Boolean)
    const courseExpired = Boolean(plan.end_date && String(plan.end_date) < todayIso)
    activePlans.push({
      itemName: item ? item.name : '未知药品',
      memberName: memberName,
      dosage: dosageParts.length ? dosageParts.join(' · ') : '未登记',
      freq: FREQ_LABELS[plan.freq] || '频次未知',
      times: Array.isArray(plan.times) && plan.times.length ? plan.times.join(' / ') : '未设时段',
      course: (plan.start_date || '未设开始') + ' 至 ' + (plan.end_date || '未设结束日期'),
      status: courseExpired ? '疗程已到期' : (PLAN_STATUS_LABELS[plan.status] || '进行中'),
    })
  })

  const lines = []
  const houseLabel = opts.householdName ? '（' + escapeMdCell(opts.householdName) + '）' : ''
  lines.push('# 小咪掌家记 · 家庭库存与用药摘要' + houseLabel)
  lines.push('')
  lines.push('导出日期：' + todayIso)
  lines.push('')

  if (activeItems.length === 0 && activePlans.length === 0) {
    lines.push('家里目前还没有登记在库物品和进行中的用药计划，后续新增物品或计划后再导出即可生成完整清单。')
  } else {
    let summary = '当前在库 ' + activeItems.length + ' 种物品（' + activeBatches.length + ' 个有效批次）；其中已过期 ' +
      expiredRows.length + ' 项、即将到期 ' + soonRows.length + ' 项，进行中的用药计划 ' + activePlans.length + ' 条。'
    if (expiredRows.length > 0) summary += '已过期物品请优先核对处理，避免误食或误用。'
    else if (soonRows.length > 0) summary += '近期有物品即将到期，建议优先消耗。'
    else if (activeItems.length > 0) summary += '目前在库物品均未临期。'
    lines.push(summary)
  }

  // 一、已过期与临期提醒
  lines.push('')
  lines.push('## 一、已过期与临期提醒')
  lines.push('')
  lines.push('### 已过期（' + expiredRows.length + ' 项）')
  lines.push('')
  if (!expiredRows.length) {
    lines.push('当前没有已过期物品。')
  } else {
    lines.push('| 物品 | 分类 | 数量 | 存放位置 | 到期日 | 状态 |')
    lines.push('| --- | --- | --- | --- | --- | --- |')
    expiredRows.forEach(function (r) {
      lines.push('| ' + [
        escapeMdCell(r.name),
        escapeMdCell(r.category),
        escapeMdCell(r.qty),
        escapeMdCell(r.locName),
        escapeMdCell(r.expiry),
        escapeMdCell(r.statusText),
      ].join(' | ') + ' |')
    })
  }

  lines.push('')
  lines.push('### 即将到期（' + soonRows.length + ' 项）')
  lines.push('')
  if (!soonRows.length) {
    lines.push('当前没有临期物品。')
  } else {
    lines.push('| 物品 | 分类 | 数量 | 存放位置 | 到期日 | 剩余 |')
    lines.push('| --- | --- | --- | --- | --- | --- |')
    soonRows.forEach(function (r) {
      lines.push('| ' + [
        escapeMdCell(r.name),
        escapeMdCell(r.category),
        escapeMdCell(r.qty),
        escapeMdCell(r.locName),
        escapeMdCell(r.expiry),
        escapeMdCell(r.statusText),
      ].join(' | ') + ' |')
    })
  }

  // 二、在库物品清单（按分类）
  lines.push('')
  lines.push('## 二、在库物品清单（按分类）')
  lines.push('')
  if (!activeItems.length) {
    lines.push('当前暂无在库物品。')
  } else {
    const byCategory = new Map()
    CATEGORIES.forEach(function (c) { byCategory.set(c.value, []) })
    activeItems.forEach(function (item) {
      const key = byCategory.has(item.category) ? item.category : 'other'
      byCategory.get(key).push(item)
    })
    CATEGORIES.forEach(function (cat) {
      const list = byCategory.get(cat.value) || []
      if (!list.length) return
      lines.push('### ' + cat.label + '（' + list.length + ' 种）')
      lines.push('')
      lines.push('| 物品名称 | 品牌 / 规格 | 当前库存 | 存放位置 | 最早到期日 | 条码 |')
      lines.push('| --- | --- | --- | --- | --- | --- |')
      list.forEach(function (item) {
        const stock = stockQuantity(stockTotals, item)
        const itemBatches = batchesByItem.get(String(item.id)) || []
        const locSet = new Set(itemBatches.map(function (b) { return b.locName }))
        const locText = locSet.size ? Array.from(locSet).join('、') : '未指定位置'
        const dated = itemBatches.map(function (b) { return b.expiry }).filter(Boolean).sort()
        const earliest = dated.length ? dated[0] : '无到期日'
        const brandSpec = [item.brand, item.spec].map(function (s) { return String(s || '').trim() }).filter(Boolean).join(' / ')
        lines.push('| ' + [
          escapeMdCell(item.name),
          escapeMdCell(brandSpec),
          escapeMdCell(formatQty(stock.quantity, stock.unit)),
          escapeMdCell(locText),
          escapeMdCell(earliest),
          escapeMdCell(item.barcode),
        ].join(' | ') + ' |')
      })
      lines.push('')
    })
  }

  // 三、在库物品分布（按存放位置）
  lines.push('## 三、在库物品分布（按存放位置）')
  lines.push('')
  if (!activeBatches.length) {
    lines.push('当前暂无可按存放位置汇总的有效批次。')
  } else {
    const byLocation = new Map()
    activeBatches.forEach(function (entry) {
      if (!byLocation.has(entry.locName)) byLocation.set(entry.locName, [])
      byLocation.get(entry.locName).push(entry)
    })
    const locNames = Array.from(byLocation.keys()).sort(function (a, b) {
      if (a === '未指定位置') return 1
      if (b === '未指定位置') return -1
      return a.localeCompare(b, 'zh-CN')
    })
    locNames.forEach(function (locName) {
      const entries = byLocation.get(locName)
      lines.push('### ' + escapeMdCell(locName) + '（' + entries.length + ' 个批次）')
      lines.push('')
      entries.forEach(function (entry) {
        const qtyText = formatQty(entry.batch.quantity, entry.batch.unit || entry.item.unit)
        const expText = entry.expiry ? '到期 ' + entry.expiry : '无到期日'
        lines.push('- **' + escapeMdCell(entry.item.name) + '**：' + escapeMdCell(qtyText) + '（' + escapeMdCell(expText) + '）')
      })
      lines.push('')
    })
  }

  // 四、用药计划
  lines.push('## 四、用药计划')
  lines.push('')
  if (!activePlans.length) {
    lines.push('当前没有进行中的用药计划。')
  } else {
    lines.push('| 药品名称 | 服药人 | 规格 / 剂量 | 频次 | 服药时间 | 疗程 | 状态 |')
    lines.push('| --- | --- | --- | --- | --- | --- | --- |')
    activePlans.forEach(function (p) {
      lines.push('| ' + [
        escapeMdCell(p.itemName),
        escapeMdCell(p.memberName),
        escapeMdCell(p.dosage),
        escapeMdCell(p.freq),
        escapeMdCell(p.times),
        escapeMdCell(p.course),
        escapeMdCell(p.status),
      ].join(' | ') + ' |')
    })
  }
  if (historyPlanCount > 0) {
    lines.push('')
    lines.push('另有 ' + historyPlanCount + ' 条已结束或已取消的历史计划，可在小程序「用药」页查看。')
  }

  lines.push('')
  lines.push('> 说明：本摘要仅用于家庭日常库存整理与用药核对，不构成医疗建议；文件含家庭记录，请妥善保管。')
  return lines.join('\n') + '\n'
}

async function buildFamilyExport(hid, format = 'json', options) {
  if (hid === undefined || hid === null || hid === '') {
    throw new Error('缺少家庭 id')
  }
  if (format === 'csv') {
    const items = await fetchTable(TABLES[0], hid)
    return { itemsCsv: buildItemsCsv(items) }
  }
  if (format === 'markdown') {
    const defs = [TABLES[0], TABLES[1], TABLES[2], TABLES[4], MEMBER_SUMMARY_TABLE]
    const snapshot = {}
    const stats = {}
    for (let i = 0; i < defs.length; i++) {
      const def = defs[i]
      const rows = await fetchTable(def, hid)
      snapshot[def.key] = rows
      stats[def.key] = rows.length
    }
    return {
      markdown: buildFamilyMarkdown(snapshot, options),
      stats: stats,
    }
  }
  const tables = {}
  const stats = {}
  for (let i = 0; i < TABLES.length; i++) {
    const def = TABLES[i]
    const rows = await fetchTable(def, hid)
    tables[def.key] = rows
    stats[def.key] = rows.length
  }
  const json = {
    app: 'mi-toolbox',
    schemaVersion: 'v1.8',
    exportedAt: new Date().toISOString(),
    householdId: hid,
    tables: tables,
  }
  return {
    json: json,
    itemsCsv: buildItemsCsv(tables.items),
    stats: stats,
  }
}

// 写入用户目录后转发到微信会话；返回值三态，不抛出：
//   { ok: true, path }        分享成功
//   { canceled: true, path }  用户主动取消分享（文件已落盘）
//   { saved: true, path, error } 已写入但客户端不支持分享
//   { error: '中文提示' }     写入失败或分享失败
function writeAndShare(fileName, content) {
  return new Promise(function (resolve) {
    try {
      const filePath = wx.env.USER_DATA_PATH + '/' + fileName
      const fs = wx.getFileSystemManager()
      fs.writeFile({
        filePath: filePath,
        data: content,
        encoding: 'utf8',
        success: function () {
          if (typeof wx.shareFileMessage !== 'function') {
            resolve({ saved: true, path: filePath, error: '当前微信版本不支持分享文件' })
            return
          }
          wx.shareFileMessage({
            filePath: filePath,
            fileName: fileName,
            success: function () {
              resolve({ ok: true, path: filePath })
            },
            fail: function (err) {
              const msg = (err && (err.errMsg || err.errMessage)) || ''
              // 用户取消也会走 fail，不能当成导出失败
              if (msg.toLowerCase().indexOf('cancel') >= 0) {
                resolve({ canceled: true, path: filePath })
                return
              }
              console.warn('shareFileMessage fail:', msg)
              // 文件已写入成功，只是分享调用未完成（环境限制/系统错误）——按 saved 语义返回，
              // 不报「导出失败」，避免用户误以为备份没生成
              resolve({ saved: true, path: filePath, error: '分享未成功' })
            },
          })
        },
        fail: function (err) {
          console.warn('writeFile fail:', (err && (err.errMsg || err.message)) || '')
          resolve({ error: '写入本地文件失败' })
        },
      })
    } catch (e) {
      console.warn('writeAndShare exception:', (e && e.message) || '')
      resolve({ error: '写入本地文件失败' })
    }
  })
}

module.exports = {
  buildFamilyExport,
  buildFamilyMarkdown,
  escapeMdCell,
  writeAndShare,
}
