#!/usr/bin/env node
// WorkBuddy DB 逐表 CSV -> 自建 PostgREST/PG 迁移工具（离线解析 + 生成 SQL，绝不自动连生产库）
// 边界：只读输入 CSV；输出参数化 SQL 到 stdout 或文件；不做任何网络/数据库连接。
// 契约：WorkBuddy 逐表 CSV 导出保留原始记录 ID；JSON 嵌套字段被扁平化；身份认证数据不可导出（单独方案处理）。
// 本工具处理业务表；身份映射表 mi_stage.wechat_identity 不在 CSV 范围（见 docs migration 身份重绑方案）。
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// ---- 表模型：列类型 + 是否 IDENTITY(需 OVERRIDING SYSTEM VALUE) + JSONB 列（扁平化重建） + FK + 跨表家庭一致 ----
// 覆盖当前目标 schema 全部 12 张业务表（sql/02、03、06、08、09、10、11 合并后的列）：
// households/members/items/locations/batches/records/allergies/drug_allergy_links/
// medication_plans/medication_doses/medication_plan_requests/stock_intake_requests。
// 列清单以本地 sql/ 为准；真实生产若另有列，用真实生产 schema/CSV 样本核验后再补，本工具不声称已覆盖未核验项。
const TABLES = {
  households: {
    pk: 'id', identity: true,
    cols: { id: 'bigint', owner_id: 'text', name: 'text', invite_code: 'text', created_at: 'timestamptz' },
    required: ['name', 'invite_code'], fk: [],
    // owner_id 是户主校验的基准列，缺失时无法核对成员表，直接拒绝
    requireCols: ['owner_id'],
  },
  members: {
    pk: 'id', identity: true,
    cols: { id: 'bigint', household_id: 'bigint', owner_id: 'text', role: 'text', nickname: 'text', joined_at: 'timestamptz', left_at: 'timestamptz' },
    required: ['household_id'],
    // role 决定户主/成员语义，left_at 决定是否历史离开：两列缺失就无法判断撤权状态，必须拒绝而不是猜默认值
    requireCols: ['owner_id', 'role', 'left_at'],
    fk: [{ col: 'household_id', ref: 'households', refCol: 'id' }],
  },
  items: {
    pk: 'id', identity: true,
    cols: { id: 'bigint', household_id: 'bigint', name: 'text', barcode: 'text', category: 'text', brand: 'text', spec: 'text',
      unit: 'text', shelf_life_days: 'int', pao_days: 'int', low_stock_threshold: 'int', remark: 'text', visibility: 'text', created_at: 'timestamptz',
      is_deleted: 'boolean', deleted_at: 'timestamptz' },
    required: ['household_id', 'name'], fk: [],
  },
  locations: {
    pk: 'id', identity: true,
    cols: { id: 'bigint', household_id: 'bigint', name: 'text', kind: 'text', created_at: 'timestamptz' },
    required: ['household_id', 'name'], fk: [],
  },
  batches: {
    pk: 'id', identity: true,
    cols: { id: 'bigint', household_id: 'bigint', item_id: 'bigint', production_date: 'date', expiry_date: 'date', quantity: 'numeric',
      unit: 'text', location_id: 'bigint', status: 'text', opened_at: 'timestamptz', price: 'numeric', source: 'text',
      owner_id: 'text', owner_name: 'text', created_at: 'timestamptz',
      is_deleted: 'boolean', deleted_at: 'timestamptz', deleted_with_item: 'boolean' },
    required: ['household_id', 'item_id', 'expiry_date'],
    fk: [{ col: 'item_id', ref: 'items', refCol: 'id' }, { col: 'location_id', ref: 'locations', refCol: 'id', nullable: true }],
    householdEq: [{ col: 'item_id', ref: 'items' }, { col: 'location_id', ref: 'locations', nullable: true }],
  },
  records: {
    pk: 'id', identity: true,
    cols: { id: 'bigint', household_id: 'bigint', batch_id: 'bigint', action: 'text', quantity: 'numeric', note: 'text',
      owner_id: 'text', owner_name: 'text', created_at: 'timestamptz' },
    required: ['household_id', 'action'],
    fk: [{ col: 'batch_id', ref: 'batches', refCol: 'id', nullable: true }],
    householdEq: [{ col: 'batch_id', ref: 'batches', nullable: true }],
  },
  allergies: {
    pk: 'id', identity: true,
    cols: { id: 'bigint', member_id: 'bigint', household_id: 'bigint', allergen: 'text', created_at: 'timestamptz', category: 'text' },
    required: ['member_id', 'household_id', 'allergen'],
    fk: [{ col: 'member_id', ref: 'members', refCol: 'id' }],
    householdEq: [{ col: 'member_id', ref: 'members' }],
  },
  drug_allergy_links: {
    pk: 'id', identity: true,
    cols: { id: 'bigint', household_id: 'bigint', item_id: 'bigint', allergen: 'text', kind: 'text', created_at: 'timestamptz' },
    required: ['household_id', 'item_id', 'allergen'],
    fk: [{ col: 'item_id', ref: 'items', refCol: 'id' }],
    householdEq: [{ col: 'item_id', ref: 'items' }],
  },
  medication_plans: {
    pk: 'id', identity: true, jsonb: { times: 'jsonb' },
    cols: { id: 'bigint', household_id: 'bigint', item_id: 'bigint', member_id: 'bigint', times: 'jsonb', freq: 'text',
      start_date: 'date', end_date: 'date', miss_threshold_minutes: 'int', status: 'text', created_at: 'timestamptz', updated_at: 'timestamptz' },
    required: ['household_id', 'item_id', 'member_id', 'times', 'start_date'],
    fk: [{ col: 'item_id', ref: 'items', refCol: 'id' }, { col: 'member_id', ref: 'members', refCol: 'id' }],
    householdEq: [{ col: 'item_id', ref: 'items' }, { col: 'member_id', ref: 'members' }],
  },
  medication_doses: {
    pk: 'id', identity: true,
    cols: { id: 'bigint', household_id: 'bigint', plan_id: 'bigint', scheduled_at: 'timestamptz', confirmed_at: 'timestamptz', status: 'text', created_at: 'timestamptz' },
    required: ['household_id', 'plan_id', 'scheduled_at'],
    fk: [{ col: 'plan_id', ref: 'medication_plans', refCol: 'id' }],
    householdEq: [{ col: 'plan_id', ref: 'medication_plans' }],
  },
  medication_plan_requests: {
    pk: 'composite', identity: false, jsonb: { submitted: 'jsonb' },
    cols: { actor_id: 'text', request_id: 'uuid', plan_id: 'bigint', submitted: 'jsonb', created_at: 'timestamptz' },
    required: ['actor_id', 'request_id', 'plan_id', 'submitted'],
    fk: [{ col: 'plan_id', ref: 'medication_plans', refCol: 'id' }],
  },
  // sql/11-stock-intake-transaction.sql：stock_intake_requests（事务请求表，无 household 等值校验，靠 plan/item/batch 间接）
  stock_intake_requests: {
    pk: 'composite', identity: false, jsonb: { submitted: 'jsonb' },
    cols: { actor_id: 'text', request_id: 'uuid', household_id: 'bigint', item_id: 'bigint', batch_id: 'bigint', submitted: 'jsonb', created_at: 'timestamptz' },
    required: ['actor_id', 'request_id', 'household_id', 'item_id', 'batch_id', 'submitted'],
    fk: [{ col: 'item_id', ref: 'items', refCol: 'id' }, { col: 'batch_id', ref: 'batches', refCol: 'id' }],
    householdEq: [{ col: 'item_id', ref: 'items' }, { col: 'batch_id', ref: 'batches' }],
  },
}
// 拓扑导入顺序（FK 依赖在前）
const ORDER = ['households', 'members', 'items', 'locations', 'batches', 'records', 'allergies', 'drug_allergy_links', 'medication_plans', 'medication_doses', 'medication_plan_requests', 'stock_intake_requests']

// ---- RFC4180 CSV 解析（BOM、引号内逗号/换行、双写引号）----
function parseCsv(text) {
  let s = String(text)
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1)
  const rows = []
  let row = [], field = ''
  // state: 'field_start'（字段开头，允许开启引号） | 'in_quoted'（引号内） |
  //        'after_quote'（闭引号后，只允许逗号/换行/EOF） | 'unquoted'（普通字段中，不允许再出现引号）
  let state = 'field_start'
  let error = null
  const endField = () => {
    // PostgreSQL COPY CSV distinguishes quoted empty strings from null.
    row.push(field === '' && state === 'after_quote' ? null : field)
    field = ''; state = 'field_start'
  }
  const endRow = () => { endField(); rows.push(row); row = [] }
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (state === 'in_quoted') {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++ } else state = 'after_quote'
      } else field += c
    } else if (state === 'after_quote') {
      // 闭引号之后只允许 逗号 / 换行 / 回车 / EOF；出现其他字符即非法（否则会静默拼接）
      if (c === ',') endField()
      else if (c === '\n') endRow()
      else if (c === '\r') { endRow(); if (s[i + 1] === '\n') i++ }
      else { error = 'quote_after_chars'; break }
    } else {
      // field_start 或 unquoted
      if (c === '"') {
        if (state === 'field_start') { state = 'in_quoted' }
        else { error = 'quote_mid_field'; break } // unquoted 中再遇引号 → 非法
      } else if (c === ',') endField()
      else if (c === '\n') endRow()
      else if (c === '\r') { endRow(); if (s[i + 1] === '\n') i++ }
      else { field += c; if (state === 'field_start') state = 'unquoted' }
    }
  }
  if (!error) {
    if (state === 'in_quoted') error = 'unclosed_quote'
    else if (state === 'after_quote' || state === 'unquoted' || field.length || row.length) endRow()
  }
  // 丢弃全空行
  const cleaned = rows.filter((r) => !(r.length === 1 && r[0] === ''))
  return { rows: cleaned, error }
}

// ---- 字段转换：空->null；按类型校验；JSONB 扁平化重建建议 ----
function convert(value, type, ctx) {
  if (value === null) return type === 'text' ? { value: '' } : { error: 'quoted_empty:' + ctx }
  if (value === '' || value === undefined) return { value: null }
  if (type === 'text') return { value: String(value) }
  if (type === 'bigint' || type === 'int') {
    if (!/^-?\d+$/.test(String(value).trim())) return { error: `not_integer:${ctx}` }
    const n = BigInt(String(value).trim())
    if (BigInt.asIntN(type === 'int' ? 32 : 64, n) !== n) return { error: 'integer_range:' + ctx }
    return { value: String(n) }
  }
  if (type === 'numeric') {
    if (!/^-?\d+(\.\d+)?$/.test(String(value).trim())) return { error: `not_numeric:${ctx}` }
    return { value: String(value).trim() }
  }
  if (type === 'uuid') {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value).trim())) return { error: `not_uuid:${ctx}` }
    return { value: String(value).trim() }
  }
  if (type === 'date' || type === 'timestamptz') {
    const v = String(value).trim()
    const day = v.slice(0, 10)
    const date = new Date(day + 'T00:00:00Z')
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day ||
        (type === 'date' ? v !== day : !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d(?::?\d\d)?)$/.test(v))) {
      return { error: `not_date:${ctx}` }
    }
    return { value: v }
  }
  if (type === 'boolean') {
    const v = String(value).trim().toLowerCase()
    if (v === 'true' || v === 't' || v === '1') return { value: 'true' }
    if (v === 'false' || v === 'f' || v === '0') return { value: 'false' }
    return { error: `not_boolean:${ctx}` }
  }
  if (type === 'jsonb') {
    const v = String(value)
    try { JSON.parse(v); return { value: v, jsonParsed: true } }
    catch { return { error: `invalid_json:${ctx}` } }
  }
  return { error: `unknown_type:${type}` }
}

// 将 WorkBuddy 扁平化的列还原为 JSONB。当前代码【实际支持】的列名语法（parseFlattenPath 正则
// `.key` 与 `[N]` 两种段）：root、root[0]（数字下标）、root.key（对象键）、root[0].key、root.key.sub。
// 【不支持】点号数字下标（root.0）与双括号（root[ ][key]）；遇到无法识别形态的未知列按 unknown 报错，
// 不静默丢字段。整列本身就是 JSON 文本的情形由 convert(jsonb) 直接解析。真实 WorkBuddy 扁平化
// 命名规则仍须用真实导出样本核验校准，本支持范围不代表已覆盖全部可能形态。
function parseFlattenPath(h, root) {
  // 返回路径数组，例如 submitted.a -> ['a']；times[0] -> [0]；payload[1].x -> [1,'x']
  if (!h.startsWith(root)) return null
  let rest = h.slice(root.length)
  if (rest === '') return []
  if (!/^[.[]/.test(rest)) return null
  const parts = []
  const re = /\.([A-Za-z_][\w]*)|\[(\d+)\]/g
  let m, pos = 0
  while ((m = re.exec(rest)) !== null) {
    if (m.index !== pos) return null
    if (parts.length >= 32 || (m[2] && (Number(m[2]) > 10000 || String(Number(m[2])) !== m[2]))) return null
    parts.push(m[1] !== undefined ? m[1] : Number(m[2]))
    pos = re.lastIndex
  }
  if (pos !== rest.length) return null
  return parts
}
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
function isDangerousPath(path) { return path.some((k) => typeof k === 'string' && DANGEROUS_KEYS.has(k)) }
function setPath(obj, path, value) {
  // 调用方须先经 isDangerousPath 过滤；此处防御性再次拒绝，绝不写原型链
  if (isDangerousPath(path)) return false
  let cur = obj
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i]
    if (Array.isArray(cur) !== (typeof k === 'number')) return false
    if (!Object.hasOwn(cur, k)) cur[k] = typeof path[i + 1] === 'number' ? [] : Object.create(null)
    if (!cur[k] || typeof cur[k] !== 'object') return false
    cur = cur[k]
  }
  const last = path.at(-1)
  if (Object.hasOwn(cur, last) || Array.isArray(cur) !== (typeof last === 'number')) return false
  cur[last] = value
  return true
}
function coerceScalar(v) { try { return JSON.parse(v) } catch { return v } }
function reassembleFlattened(header, cells, jsonbCols) {
  const out = {}
  const consumed = new Set()
  for (const jc of jsonbCols) {
    const direct = header.indexOf(jc)
    if (direct >= 0 && cells[direct] !== '') { out[jc] = cells[direct]; consumed.add(jc); continue }
    const matched = []
    header.forEach((h, i) => {
      const p = parseFlattenPath(h, jc)
      if (p && p.length) matched.push({ path: p, value: cells[i], h })
    })
    if (!matched.length) continue
    // 安全：CSV 派生键不得写对象原型（__proto__/constructor/prototype）
    const unsafe = matched.filter((x) => isDangerousPath(x.path))
    if (unsafe.length) {
      out.__unsafe__ = (out.__unsafe__ || []).concat(unsafe.map((x) => x.h))
      matched.forEach((x) => consumed.add(x.h))
      continue
    }
    const allNumeric = matched.every((x) => typeof x.path[0] === 'number')
    const root = allNumeric ? [] : Object.create(null) // 无原型，额外防污染
    let sparse = false
    for (const x of matched) {
      const value = coerceScalar(x.value)
      if ((typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)) ||
          !setPath(root, x.path, value)) {
        out.__unsafe__ = (out.__unsafe__ || []).concat(x.h)
      }
    }
    if (allNumeric) {
      for (let i = 0; i < root.length; i++) if (root[i] === undefined) { root[i] = null; sparse = true }
    }
    out[jc] = JSON.stringify(root)
    out.__flattened__ = (out.__flattened__ || []).concat(jc)
    if (sparse) out.__sparse__ = (out.__sparse__ || []).concat(jc)
    matched.forEach((x) => consumed.add(x.h))
  }
  return { out, consumed }
}

function loadTableCsv(dir, name, def) {
  const path = join(dir, name + '.csv')
  let raw
  // 缺任一已声明表文件：默认拒绝生成（防止漏导整表被当成"校验成功"）。
  // 允许「仅表头 CSV」表示空表；完全空文件（无表头）报错；表头不得为空列或重名。
  try { raw = readFileSync(path, 'utf8') } catch { return { present: false, rows: [], errors: [`missing_table_file:${name}`], warnings: [], presentCols: [] } }
  const parsedCsv = parseCsv(raw)
  if (parsedCsv.error) return { present: true, rows: [], errors: [`${parsedCsv.error}:${name}`], warnings: [], presentCols: [] }
  const grid = parsedCsv.rows
  // 仅表头（grid 只有一行）= 合法空表；完全空文件（0 行）视为缺列无法确认，报错。
  if (!grid.length) return { present: true, rows: [], errors: [`empty_file_no_header:${name}`], warnings: [], presentCols: [] }
  // 表头校验：拒空表头、拒重复表头（同名列会让后值覆盖前值、可悄然替换原始ID）
  const header = grid[0].map((h) => (h || '').trim())
  const emptyHeaders = header.filter((h) => h === '')
  if (emptyHeaders.length) return { present: true, rows: [], errors: [`empty_header_column:${name}`], warnings: [], presentCols: [] }
  const dupHeaders = header.filter((h, i) => header.indexOf(h) !== i)
  if (dupHeaders.length) return { present: true, rows: [], errors: [`duplicate_header:${name}:${[...new Set(dupHeaders)].join('|')}`], warnings: [], presentCols: [] }
  const jsonbCols = Object.keys(def.cols).filter((c) => def.cols[c] === 'jsonb')
  const isFlattenPath = (h) => jsonbCols.some((j) => { const p = parseFlattenPath(h, j); return p && p.length })
  const unknown = header.filter((h) => !Object.hasOwn(def.cols, h) && !isFlattenPath(h))
  const missing = Object.keys(def.cols).filter((c) => {
    if (header.includes(c)) return false
    if (jsonbCols.includes(c) && header.some((h) => { const p = parseFlattenPath(h, c); return p && p.length })) return false
    return true
  })
  const errors = []
  const warnings = []
  for (const key of jsonbCols) {
    if (header.includes(key) && header.some(h => parseFlattenPath(h, key)?.length)) errors.push('ambiguous_json:' + name + '.' + key)
  }
  if (unknown.length) errors.push(`unknown_columns:${name}:${unknown.join('|')}`)
  // 缺失列：required 缺失 -> 错误；可选缺失 -> 警告（不阻断，DB 默认值生效，该列不入 INSERT）
  const missingRequired = missing.filter((c) => def.required.includes(c))
  const missingOptional = missing.filter((c) => !def.required.includes(c))
  if (missingRequired.length) errors.push(`missing_required_columns:${name}:${missingRequired.join('|')}`)
  if (missingOptional.length) warnings.push(`absent_optional_columns:${name}:${missingOptional.join('|')}`)
  // 关键列缺失：不允许用 DB 默认值兜底，直接拒绝（缺 role/left_at 会掩盖撤权状态）
  const missingStrict = (def.requireCols || []).filter((c) => missing.includes(c))
  if (missingStrict.length) errors.push(`missing_columns:${name}:${missingStrict.join('|')}`)
  const rows = []
  const flattenedNames = new Set()
  grid.slice(1).forEach((cells, idx) => {
    if (cells.length === 1 && cells[0] === '') return
    if (cells.length !== header.length) { errors.push(`col_count_mismatch:${name}:row${idx + 2}`); return }
    const obj = {}
    let rowOk = true
    const flat = reassembleFlattened(header, cells, jsonbCols)
    ;(flat.out.__flattened__ || []).forEach((jc) => flattenedNames.add(jc))
    if (flat.out.__sparse__) errors.push(`sparse_json:${name}:${flat.out.__sparse__.join('|')}[row${idx + 2}]`)
    if (flat.out.__unsafe__) { errors.push(`unsafe_json_key:${name}:${flat.out.__unsafe__.join('|')}[row${idx + 2}]`); rowOk = false }
    header.forEach((h, j) => {
      if (flat.consumed.has(h)) return
      if (!Object.hasOwn(def.cols, h)) return
      const r = convert(cells[j], def.cols[h], `${name}.${h}[row${idx + 2}]`)
      if (r.error) { errors.push(r.error); rowOk = false }
      obj[h] = r.value
    })
    for (const jc of jsonbCols) {
      if (!(jc in obj) && flat.out[jc] !== undefined) {
        const r = convert(flat.out[jc], 'jsonb', `${name}.${jc}[row${idx + 2}]`)
        if (r.error) { errors.push(r.error); rowOk = false }
        obj[jc] = r.value
      }
    }
    def.required.forEach((c) => { if (obj[c] === null || obj[c] === undefined) errors.push(`missing_required:${name}.${c}[row${idx + 2}]`) })
    if (rowOk) rows.push(obj)
  })
  const presentCols = Object.keys(def.cols).filter((c) => header.includes(c) || jsonbCols.includes(c))
  return { present: true, rows, errors, warnings, header, presentCols, flattened: [...flattenedNames] }
}

// ---- 完整性：原始ID校验、重复主键、孤儿 FK、跨表家庭一致 ----
function integrity(data) {
  const findings = []
  const idSets = {}   // table -> Set(id string)
  const idHousehold = {} // table -> Map(id string -> household_id string|null)

  // 第一遍：原始 ID 必须非空、合法(bigint/uuid/composite 各按类型)、唯一；并登记 id->household 供跨表校验
  for (const name of ORDER) {
    const def = TABLES[name]; const rows = data[name] || []
    if (def.pk === 'id') {
      const seen = new Set(); const hhMap = new Map()
      for (const r of rows) {
        const raw = r.id
        if (raw === null || raw === undefined || String(raw).trim() === '') { findings.push(`missing_id:${name}`); continue }
        if (!/^\d+$/.test(String(raw).trim())) { findings.push(`invalid_id:${name}:${raw}`); continue }
        const key = String(raw).trim()
        if (seen.has(key)) findings.push(`dup_pk:${name}:${key}`)
        seen.add(key)
        hhMap.set(key, r.household_id === undefined || r.household_id === null ? null : String(r.household_id))
      }
      idSets[name] = seen; idHousehold[name] = hhMap
    } else if (def.pk === 'composite') {
      // 复合主键：非空 + 离线查重（同一 actor_id+request_id 重复会让 DB 执行时唯一冲突回滚）
      const pkCols = ['actor_id', 'request_id']
      const seen = new Set()
      for (const r of rows) {
        let pkOk = true
        for (const c of pkCols) {
          if (r[c] === null || r[c] === undefined || String(r[c]).trim() === '') { findings.push(`missing_pk:${name}.${c}`); pkOk = false }
        }
        if (!pkOk) continue
        const key = pkCols.map((c) => String(r[c]).trim()).join('\u0001')
        if (seen.has(key)) findings.push(`dup_pk:${name}:${pkCols.map((c) => String(r[c]).trim()).join('+')}`)
        seen.add(key)
      }
    }
  }

  // 第二遍：FK 存在性 + 跨表家庭一致（子行 household_id 必须等于被引用行 household_id）
  for (const name of ORDER) {
    const def = TABLES[name]; const rows = data[name] || []
    for (const fk of def.fk) {
      const refSet = idSets[fk.ref] || new Set()
      for (const r of rows) {
        const v = r[fk.col]
        if (v === null || v === undefined) { if (!fk.nullable) findings.push(`null_fk:${name}.${fk.col}`); continue }
        if (!refSet.has(String(v))) findings.push(`orphan_fk:${name}.${fk.col}=${v}->${fk.ref}`)
      }
    }
    // 跨表家庭一致：对被引用的子表，比对 household_id
    for (const he of (def.householdEq || [])) {
      const refHh = idHousehold[he.ref] || new Map()
      for (const r of rows) {
        const v = r[he.col]
        if (v === null || v === undefined) { if (!he.nullable) findings.push(`null_householdeq:${name}.${he.col}`); continue }
        const childHh = r.household_id === null || r.household_id === undefined ? null : String(r.household_id)
        const refVal = refHh.get(String(v))
        if (refVal === undefined) continue // 孤儿由上面 orphan_fk 报
        if (childHh !== null && refVal !== null && childHh !== refVal) {
          findings.push(`cross_household:${name}.${he.col}=${v} household=${childHh}!=ref.${he.ref}.household=${refVal}`)
        }
      }
    }
  }
  // 跨家庭一致：有 household_id 的子行，其 household_id 必须在 households
  const hh = idSets.households || new Set()
  for (const name of ORDER) {
    if (!(TABLES[name].cols.household_id)) continue
    for (const r of (data[name] || [])) {
      const h = r.household_id
      // hh 为空时不再因 size=0 静默跳过：只要子行有 household_id 却不在 households 集合即报孤儿
      if (h !== null && h !== undefined && !hh.has(String(h))) findings.push(`orphan_household:${name}:${h}`)
    }
  }

  // 成员/户主语义：缺户主、重复户主、户主与 households.owner_id 不符、非法角色一律拒绝；
  // 合法空 left_at（在册）与有值 left_at（历史离开）都保留，历史成员不因撤权被丢弃。
  const members = data.members || []
  if (members.length) {
    const activeOwners = new Map()   // household_id -> 在册 owner 的 owner_id 列表
    const activeByUser = new Map()   // owner_id -> 在册身份数（DB 唯一索引只允许 1 个）
    for (const m of members) {
      const role = m.role === null || m.role === undefined ? null : String(m.role).trim()
      const user = m.owner_id === null || m.owner_id === undefined ? '' : String(m.owner_id).trim()
      if (role !== 'owner' && role !== 'member') findings.push(`invalid_role:members:row=${m.id === undefined ? '?' : m.id}:role=${role === null ? 'null' : role}`)
      if (!user) findings.push(`missing_member_owner:members:${m.id === undefined ? '?' : m.id}`)
      const leftRaw = m.left_at === null || m.left_at === undefined ? '' : String(m.left_at).trim()
      const left = leftRaw !== ''
      if (role === 'owner' && left) findings.push(`left_owner:members:row=${m.id === undefined ? '?' : m.id}`)
      if (left) continue // 历史离开成员：只做角色校验，不参与在册统计
      const hid = m.household_id === null || m.household_id === undefined ? '' : String(m.household_id)
      if (role === 'owner') {
        if (!activeOwners.has(hid)) activeOwners.set(hid, [])
        activeOwners.get(hid).push(user)
      }
      if (user) activeByUser.set(user, (activeByUser.get(user) || 0) + 1)
    }
    // 只报“存在多份在册身份”与数量，不在报告里输出账号标识
    for (const [, count] of activeByUser) if (count > 1) findings.push(`multiple_active_membership:members:rows=${count}`)
    for (const hrow of (data.households || [])) {
      const hid = String(hrow.id)
      const declared = hrow.owner_id === null || hrow.owner_id === undefined ? '' : String(hrow.owner_id).trim()
      const owners = (activeOwners.get(hid) || []).filter((u) => u !== '')
      if (!declared) findings.push(`missing_household_owner_id:households:${hid}`)
      if (owners.length === 0) findings.push(`missing_owner:households:${hid}`)
      else if (owners.length > 1) findings.push(`duplicate_owner:households:${hid}`)
      else if (declared && owners[0] !== declared) findings.push(`owner_mismatch:households:${hid}`)
    }
  }
  return findings
}

function sqlLiteral(v, type) {
  if (v === null) return 'NULL'
  if (type === 'jsonb') return `'${String(v).replace(/'/g, "''")}'::jsonb`
  if (type === 'boolean') return (v === 'true' || v === true) ? 'true' : (v === 'false' || v === false ? 'false' : 'NULL')
  // 数值类型按字面量直出（避免引号后被 PG 当作 text→隐式转换问题），非数值仍走字符串
  if (type === 'bigint' || type === 'int' || type === 'numeric') {
    const s = String(v).trim()
    return /^-?\d+(\.\d+)?$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`
  }
  return `'${String(v).replace(/'/g, "''")}'`
}

function emitSql(data, { schema = 'public', presentCols = {} } = {}) {
  if (schema !== 'public') throw new Error('Only the isolated public schema is supported')
  const out = []
  out.push('BEGIN;')
  out.push("SET LOCAL standard_conforming_strings = on; SET LOCAL lock_timeout = '5s';")
  out.push("DO $$ BEGIN IF current_setting('mi.import_scope',true) IS DISTINCT FROM 'isolated' THEN RAISE EXCEPTION 'isolated database acknowledgement required'; END IF; END $$;")
  out.push('LOCK TABLE ' + ORDER.map(n => 'public.' + n).join(', ') + ' IN SHARE ROW EXCLUSIVE MODE;')
  const actions = [], comparisons = [], restarts = []
  for (const name of ORDER) {
    const def = TABLES[name]; const rows = data[name] || []
    if (!rows.length) {
      comparisons.push('EXISTS (SELECT FROM public.' + name + ')')
      continue
    }
    // 仅插入 CSV 实际存在的列，缺失列交给 DB 默认值，避免把 NOT NULL DEFAULT 写成 NULL
    const cols = (presentCols[name] && presentCols[name].length) ? presentCols[name] : Object.keys(def.cols)
    const colList = cols.map((c) => `"${c}"`).join(',')
    const override = def.identity ? ' OVERRIDING SYSTEM VALUE' : ''
    const source = 'src_' + name
    out.push(`CREATE TEMP TABLE ${source} ON COMMIT DROP AS SELECT ${colList} FROM public.${name} WITH NO DATA;`)
    for (const r of rows) {
      const vals = cols.map((c) => sqlLiteral(r[c] === undefined ? null : r[c], def.cols[c])).join(',')
      out.push(`INSERT INTO pg_temp.${source} VALUES (${vals});`)
    }
    const target = `SELECT ${colList} FROM public.${name}`
    const expected = `SELECT * FROM pg_temp.${source}`
    comparisons.push(`EXISTS (${expected} EXCEPT ALL ${target}) OR EXISTS (${target} EXCEPT ALL ${expected})`)
    // Historical batches are loaded before restoring the item's tombstone.
    // Recreate historical memberships with a temporary unique actor inside this empty,
    // locked transaction. This keeps the active recipient trigger and all RLS intact.
    const history = name === 'members' && cols.includes('left_at') && rows.some(r => r.left_at)
    const projection = cols.map(c => history && c === 'owner_id' ? "CASE WHEN left_at IS NULL THEN owner_id ELSE 'mi-import-' || gen_random_uuid()::text END"
      : history && c === 'left_at' ? 'NULL'
      : name === 'items' && c === 'is_deleted' ? 'false'
      : name === 'items' && c === 'deleted_at' ? 'NULL' : '"' + c + '"').join(',')
    actions.push(`INSERT INTO public.${name} (${colList})${override} SELECT ${projection} FROM pg_temp.${source};`)
  }
  if (data.members?.some(r=>r.left_at)) {
    actions.push("IF EXISTS (SELECT FROM public.medication_plans p JOIN pg_temp.src_members m ON m.id=p.member_id WHERE m.left_at IS NOT NULL AND p.status='active') THEN RAISE EXCEPTION 'active plan for former member'; END IF;")
    actions.push('UPDATE public.members m SET owner_id=s.owner_id,left_at=s.left_at FROM pg_temp.src_members s WHERE s.id=m.id AND s.left_at IS NOT NULL;')
  }
  if (data.items?.length && presentCols.items?.includes('is_deleted')) {
    const deleted = presentCols.items.includes('deleted_at') ? ', deleted_at=s.deleted_at' : ''
    actions.push(`UPDATE public.items t SET is_deleted=s.is_deleted${deleted} FROM pg_temp.src_items s WHERE s.id=t.id AND s.is_deleted;`)
  }
  // RESTART is transactional. setval would survive a rollback.
  for (const name of ORDER) {
    const def = TABLES[name]
    if (!def.identity || !(data[name] || []).length) continue
    let max = null
    for (const r of data[name]) {
      const s = String(r.id ?? '').trim()
      if (!/^\d+$/.test(s)) continue // 非法/缺失 id 已由 integrity 报错，这里跳过
      const b = BigInt(s)
      if (max === null || b > max) max = b
    }
    if (max === null) continue
    restarts.push(`EXECUTE format('ALTER SEQUENCE %s RESTART WITH %s', pg_get_serial_sequence('${schema}.${name}', 'id')::regclass, ${max.toString()}::numeric + 1);`)
  }
  out.push('DO $import$ BEGIN')
  out.push('IF NOT (' + ORDER.map(n => 'EXISTS (SELECT FROM public.' + n + ')').join(' OR ') + ') THEN')
  out.push(...actions, ...restarts, 'END IF;')
  out.push('IF ' + comparisons.join('\n OR ') + " THEN RAISE EXCEPTION 'snapshot differs from target, refusing merge'; END IF;")
  out.push('END $import$;')
  out.push('COMMIT;')
  return out.join('\n') + '\n'
}

function main() {
  const argv = process.argv.slice(2)
  const flag = (n) => argv.includes('--' + n)
  const val = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : '' }
  if (flag('selftest')) { selftest(); return }
  const dir = val('dir')
  if (!dir) { console.log('REFUSED=missing --dir'); process.exit(2) }
  const data = {}, errors = [], warnings = [], stats = {}, presentCols = {}
  if (readdirSync(dir).some(file => /\.csv$/i.test(file) && !ORDER.some(t => file === t+'.csv'))) errors.push('unexpected_csv')
  for (const name of ORDER) {
    const res = loadTableCsv(dir, name, TABLES[name])
    data[name] = res.rows
    stats[name] = res.rows.length
    presentCols[name] = res.presentCols || []
    errors.push(...res.errors.map((e) => `${e}`))
    warnings.push(...(res.warnings || []))
  }
  const findings = integrity(data)
  // 先校验：errors 或 findings 存在则【不生成任何可执行 SQL】，只报错误并退出 3
  if (errors.length || findings.length) {
    const report = { stats, errors:errors.map(e=>e.split(':').slice(0,2).join(':')), warnings,
      findings:findings.map(e=>e.split(':').slice(0,2).join(':').split('=')[0]), sqlLines: 0, emitted: false }
    console.error('MIGRATE_REPORT=' + JSON.stringify(report))
    console.error('REFUSED_EMIT=validation_failed (no SQL generated)')
    process.exit(3)
  }
  if (flag('schema') && val('schema') !== 'public') { console.error('REFUSED=invalid_schema'); process.exit(3) }
  const sql = emitSql(data, { presentCols })
  const outFile = val('out')
  if (outFile) writeFileSync(outFile, sql, { flag: 'wx', mode: 0o600 })
  else process.stdout.write(sql)
  const report = { stats, errors, warnings, findings, sqlLines: sql.split('\n').length - 1, emitted: true }
  console.error('MIGRATE_REPORT=' + JSON.stringify(report))
}

function selftest() {
  const cases = []
  const ok = (n, cond) => cases.push(`${n}:${cond ? 'OK' : 'FAIL'}`)
  // CSV 解析：BOM + 引号内逗号 + 双写引号 + 内嵌换行
  const parsed = parseCsv('\uFEFFid,name\r\n1,"a,b"\r\n2,"line1\nline2"\r\n3,"say ""hi"""\r\n').rows
  ok('csv_header', parsed[0][0] === 'id' && parsed[0][1] === 'name')
  ok('csv_comma', parsed[1][1] === 'a,b')
  ok('csv_newline', parsed[2][1] === 'line1\nline2')
  ok('csv_quote', parsed[3][1] === 'say "hi"')
  // 未闭合引号：必须报错（不生成残缺行）
  ok('unclosed_quote', parseCsv('id,name\n1,"abc\n2,ok\n').error === 'unclosed_quote')
  // 引号仅在字段开头合法：字段中间出现引号 ab"cd → quote_mid_field（不得静默解析为 abcd）
  ok('quote_mid_field', parseCsv('id,name\n1,ab"cd\n').error === 'quote_mid_field')
  // 闭引号后只允许 , 换行 EOF：\"ab\"cd → quote_after_chars（不得拼接为 abcd）
  ok('quote_after_chars', parseCsv('id,name\n1,"ab"cd\n').error === 'quote_after_chars')
  // 合法：字段开头引号 + 闭引号后逗号
  ok('quote_legal', (() => { const r = parseCsv('a,b\n"x,y",z\n'); return !r.error && r.rows[1][0] === 'x,y' && r.rows[1][1] === 'z' })())
  // 字段转换
  ok('int_ok', convert('12', 'bigint', 'x').value === '12')
  ok('int_bad', !!convert('abc', 'bigint', 'x').error)
  ok('empty_null', convert('', 'text', 'x').value === null)
  ok('json_ok', convert('["08:00","20:00"]', 'jsonb', 'x').jsonParsed === true)
  ok('json_bad', !!convert('{bad', 'jsonb', 'x').error)
  const flat = reassembleFlattened(['times[0]', 'times[1]'], ['08:00', '20:00'], ['times'])
  ok('flatten', flat.out.times === '["08:00","20:00"]' && flat.out.__flattened__.includes('times'))
  const sub = reassembleFlattened(['submitted.a', 'submitted.b'], ['1', 'x'], ['submitted'])
  ok('flatten_obj', sub.out.submitted === '{"a":1,"b":"x"}')
  ok('date_bad', !!convert('not-a-date', 'date', 'x').error)
  ok('bool_true', convert('true', 'boolean', 'x').value === 'true' && convert('1', 'boolean', 'x').value === 'true')
  ok('bool_false', convert('false', 'boolean', 'x').value === 'false' && convert('0', 'boolean', 'x').value === 'false')
  ok('bool_bad', !!convert('yes', 'boolean', 'x').error)
  ok('sql_bool', sqlLiteral('true', 'boolean') === 'true' && sqlLiteral('false', 'boolean') === 'false')
  ok('sql_numeric_bare', sqlLiteral('3.5', 'numeric') === '3.5' && sqlLiteral('101', 'bigint') === '101')
  // 完整性：孤儿 FK / 重复主键
  const dd = { households: [{ id: '1' }], members: [{ id: '1', household_id: '1' }, { id: '1', household_id: '2' }] }
  const f = integrity(dd)
  ok('dup_pk', f.includes('dup_pk:members:1'))
  ok('orphan_household', f.some((x) => x.startsWith('orphan_household:members:2')))
  // 原始 ID 校验：缺/非法/重复
  const badId = { households: [{ id: '' }, { id: 'x1' }, { id: '2' }, { id: '2' }] }
  const fi = integrity(badId)
  ok('missing_id', fi.includes('missing_id:households'))
  ok('invalid_id', fi.some((x) => x.startsWith('invalid_id:households')))
  ok('dup_id_unique', fi.includes('dup_pk:households:2'))
  // 跨表家庭一致：drug_allergy_links.household=101 但 item 属 102 -> 必须报 cross_household
  const cross = {
    households: [{ id: '101' }, { id: '102' }],
    items: [{ id: '301', household_id: '102' }],
    drug_allergy_links: [{ id: '801', household_id: '101', item_id: '301', allergen: 'x' }],
  }
  const fc = integrity(cross)
  ok('cross_household', fc.some((x) => x.startsWith('cross_household:drug_allergy_links.item_id=301')))
  // 复合主键查重
  const dupComposite = { medication_plan_requests: [
    { actor_id: 'a', request_id: '11111111-1111-4111-8111-111111111111', plan_id: '1', submitted: '{}' },
    { actor_id: 'a', request_id: '11111111-1111-4111-8111-111111111111', plan_id: '1', submitted: '{}' },
  ] }
  ok('dup_composite_pk', integrity(dupComposite).some((x) => x.startsWith('dup_pk:medication_plan_requests:a+11111111')))
  // 危险 JSON 键拒绝
  const unsafeFlat = reassembleFlattened(['times.__proto__'], ['x'], ['times'])
  ok('unsafe_key', (unsafeFlat.out.__unsafe__ || []).includes('times.__proto__'))
  // setval 大数精确（>2^53）：BigInt 比较，不用 Number
  const bigSql = emitSql({ households: [{ id: '9007199254740993', name: 'n', invite_code: 'c', owner_id: 'u', created_at: null }] })
  ok('setval_bigint', bigSql.includes('9007199254740993') && !bigSql.includes('9007199254740992'))
  // setval 多行取最大
  const multiSql = emitSql({ households: [
    { id: '5', name: 'a', invite_code: 'c1', owner_id: 'u', created_at: null },
    { id: '9007199254740995', name: 'b', invite_code: 'c2', owner_id: 'u', created_at: null },
    { id: '7', name: 'c', invite_code: 'c3', owner_id: 'u', created_at: null },
  ] })
  ok('setval_multi_max', multiSql.includes('9007199254740995'))
  // 缺文件/空无表头 应报错（用不存在的目录）
  const missRes = loadTableCsv(join(process.cwd(), '__no_such_dir__'), 'households', TABLES.households)
  ok('missing_file_error', (missRes.errors || []).some((e) => e.startsWith('missing_table_file:')))
  // 表头边界：空表头 / 重复表头（用临时 csv 文件验证 loadTableCsv）
  {
    const tmp = mkdtempSync(join(tmpdir(), 'mi-csvselftest-'))
    const writeTmp = (name, content) => writeFileSync(join(tmp, name), content)
    writeTmp('households.csv', 'id,,name,invite_code,created_at\n1,x,n,c,t\n')
    ok('empty_header', (loadTableCsv(tmp, 'households', TABLES.households).errors || []).some((e) => e.startsWith('empty_header_column:')))
    writeTmp('households.csv', 'id,name,name,invite_code,created_at\n1,n2,n3,c,t\n')
    ok('dup_header', (loadTableCsv(tmp, 'households', TABLES.households).errors || []).some((e) => e.startsWith('duplicate_header:')))
  }
  // 同家庭应通过
  const same = {
    households: [{ id: '101' }],
    items: [{ id: '301', household_id: '101' }],
    drug_allergy_links: [{ id: '801', household_id: '101', item_id: '301', allergen: 'x' }],
  }
  ok('same_household_ok', !integrity(same).some((x) => x.startsWith('cross_household')))
  // SQL 含 OVERRIDING SYSTEM VALUE 与 setval
  const sql = emitSql({ households: [{ id: '1', name: 'n', invite_code: 'c', owner_id: 'u', created_at: null }] })
  ok('override', sql.includes('OVERRIDING SYSTEM VALUE'))
  ok('setval', sql.includes("pg_get_serial_sequence('public.households', 'id')"))
  // 成员/户主语义（P0-2）：合法数据零发现，异常必须拒绝
  const memberBase = {
    households: [{ id: '101', owner_id: 'u-owner' }],
    members: [
      { id: '1', household_id: '101', owner_id: 'u-owner', role: 'owner', left_at: null },
      { id: '2', household_id: '101', owner_id: 'u-member', role: 'member', left_at: null },
      { id: '3', household_id: '101', owner_id: 'u-left', role: 'member', left_at: '2026-11-01T00:00:00Z' },
    ],
  }
  const memberFindings = integrity(memberBase).filter((x) => /^(invalid_role|missing_owner|duplicate_owner|owner_mismatch|multiple_active_membership|left_owner|missing_member_owner|missing_household_owner_id)/.test(x))
  ok('members_valid_ok', memberFindings.length === 0)
  ok('historical_members_kept', memberBase.members.length === 3)

  const noOwner = integrity({ households: [{ id: '101', owner_id: 'u-owner' }],
    members: [{ id: '2', household_id: '101', owner_id: 'u-member', role: 'member', left_at: null }] })
  ok('missing_owner', noOwner.includes('missing_owner:households:101'))

  const dupOwner = integrity({ households: [{ id: '101', owner_id: 'u-owner' }],
    members: [
      { id: '1', household_id: '101', owner_id: 'u-owner', role: 'owner', left_at: null },
      { id: '2', household_id: '101', owner_id: 'u-other', role: 'owner', left_at: null },
    ] })
  ok('duplicate_owner', dupOwner.includes('duplicate_owner:households:101'))

  const mismatch = integrity({ households: [{ id: '101', owner_id: 'u-owner' }],
    members: [{ id: '1', household_id: '101', owner_id: 'u-imposter', role: 'owner', left_at: null }] })
  ok('owner_mismatch', mismatch.some((x) => x.startsWith('owner_mismatch:households:101')))

  const badRole = integrity({ households: [{ id: '101', owner_id: 'u-owner' }],
    members: [
      { id: '1', household_id: '101', owner_id: 'u-owner', role: 'owner', left_at: null },
      { id: '2', household_id: '101', owner_id: 'u-member', role: 'admin', left_at: null },
    ] })
  ok('invalid_role', badRole.some((x) => x.startsWith('invalid_role:members:row=')))

  const twoActive = integrity({ households: [{ id: '101', owner_id: 'u-owner' }, { id: '102', owner_id: 'u-owner2' }],
    members: [
      { id: '1', household_id: '101', owner_id: 'u-owner', role: 'owner', left_at: null },
      { id: '2', household_id: '102', owner_id: 'u-owner', role: 'member', left_at: null },
    ] })
  ok('multiple_active_membership', twoActive.some((x) => x.startsWith('multiple_active_membership:members:rows=')))

  const leftOwner = integrity({ households: [{ id: '101', owner_id: 'u-owner' }],
    members: [{ id: '1', household_id: '101', owner_id: 'u-owner', role: 'owner', left_at: '2026-11-01T00:00:00Z' }] })
  ok('left_owner', leftOwner.some((x) => x.startsWith('left_owner:members:row=')))

  // 关键列缺失：members 缺 left_at / role 必须拒绝（不允许默认值兜底）
  {
    const tmp = mkdtempSync(join(tmpdir(), 'mi-csvmembers-'))
    writeFileSync(join(tmp, 'members.csv'), 'id,household_id,owner_id,role\n1,101,u-owner,owner\n')
    const res = loadTableCsv(tmp, 'members', TABLES.members)
    ok('missing_members_left_at', (res.errors || []).some((e) => e.startsWith('missing_columns:members') && e.includes('left_at')))
    writeFileSync(join(tmp, 'members.csv'), 'id,household_id,owner_id,left_at\n1,101,u-owner,\n')
    const res2 = loadTableCsv(tmp, 'members', TABLES.members)
    ok('missing_members_role', (res2.errors || []).some((e) => e.startsWith('missing_columns:members') && e.includes('role')))
  }

  const pass = cases.every((c) => c.endsWith('OK'))
  console.log('CSV_SELFTEST=' + (pass ? 'OK' : 'FAIL') + ' cases=' + cases.length)
  console.log('CSV_CASES=' + cases.join(','))
  process.exit(pass ? 0 : 3)
}
main()
