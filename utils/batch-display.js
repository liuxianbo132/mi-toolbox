// P3 批次排序口径（原 V3 未成文，2026-12-01 定稿）：
// 物品详情的「在库批次」与「历史批次」两个分区内，都按实际到期日升序排列——
// 最早到期（含已过期/今天到期）排最前，先处理先临期的批次；
// 实际到期日相同时按批次 id 字符串序稳定排列（仅作确定性 tie-break，不承诺录入先后语义）。
// 实际到期日 = min(到期日, 开封后到期日)，由调用方写入 displayExpiry。
// 历史批次没有状态变更时间可展示，因此同样按到期日升序，与在库分区口径一致。

// 'YYYY-MM-DD' 字符串序即时间序；id 比较统一转字符串，兼容数字/字符串主键。
function compareBatchDisplay(a, b) {
  const aKey = a && a.displayExpiry ? String(a.displayExpiry) : '9999-99-99'
  const bKey = b && b.displayExpiry ? String(b.displayExpiry) : '9999-99-99'
  if (aKey !== bKey) return aKey < bKey ? -1 : 1
  const aId = a && a.id != null ? String(a.id) : ''
  const bId = b && b.id != null ? String(b.id) : ''
  if (aId !== bId) return aId < bId ? -1 : 1
  return 0
}

function sortBatchesForDisplay(rows) {
  return (Array.isArray(rows) ? rows : []).slice().sort(compareBatchDisplay)
}

module.exports = { compareBatchDisplay, sortBatchesForDisplay }
