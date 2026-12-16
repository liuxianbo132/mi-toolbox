// 阿里云百炼（华北2·北京）官方参考按量计费表（单位：元 / 百万 Token）
// 严格执行模型白名单：仅允许调用已确认享有「免费额度用完即停」的两款模型。
export const ALLOWED_MODELS = Object.freeze(['qwen3.8-flash', 'qwen-vl-ocr'])

export function isAllowedModel(modelId) {
  return typeof modelId === 'string' && ALLOWED_MODELS.includes(modelId.trim())
}

// 官方理论按量计费单价（用于评估免费额度耗尽后的长期成本，不代表免费期内实际应付账单）
export const MODEL_PRICING_CNY_PER_M = {
  'qwen3.8-flash': {
    tiers: [{ maxInputTokens: Infinity, input: 0.80, output: 2.70 }],
    freeTierQuotaTokens: 1_000_000,
    freeTierExpiresAt: '2027-03-17',
    note: 'qwen3.8-flash 官方按量参考价：输入 ¥0.80 / 输出 ¥2.70 每百万 Token（当前账户享 100 万免费额度，已开用完即停）',
  },
  'qwen-vl-ocr': {
    tiers: [{ maxInputTokens: Infinity, input: 0.30, output: 0.50 }],
    freeTierQuotaTokens: 1_000_000,
    freeTierExpiresAt: '2027-03-17',
    note: 'qwen-vl-ocr 官方按量参考价：输入 ¥0.30 / 输出 ¥0.50 每百万 Token（当前账户享 100 万免费额度，已开用完即停）',
  },
}

// 历史对照参考（仅用于文档对比，不在白名单内，禁止调用）
export const HISTORICAL_REFERENCE_PRICING = {
  'qwen3.7-flash': { input: 0.20, output: 0.80, note: '历史对比参考（未享免费额度，已禁用）' },
}

export function resolveModelRates(modelId, promptTokens = 0) {
  const entry = MODEL_PRICING_CNY_PER_M[modelId]
  if (!entry) {
    throw Object.assign(new Error(`模型 ${modelId} 不在允许白名单内（仅允许：${ALLOWED_MODELS.join(', ')}）`), {
      code: 'MODEL_NOT_ALLOWED',
      status: 403,
    })
  }
  const tier = entry.tiers.find((t) => promptTokens <= t.maxInputTokens) || entry.tiers.at(-1)
  return {
    inputPerM: tier.input,
    outputPerM: tier.output,
    matchedModel: modelId,
    freeTierQuotaTokens: entry.freeTierQuotaTokens,
    freeTierExpiresAt: entry.freeTierExpiresAt,
  }
}

export function estimateCallCostCny(modelId, usage = {}) {
  const promptTokens = Number(usage.prompt_tokens) || 0
  const completionTokens = Number(usage.completion_tokens) || 0
  const totalTokens = Number(usage.total_tokens) || (promptTokens + completionTokens)
  const rates = resolveModelRates(modelId, promptTokens)
  const inputCost = (promptTokens / 1_000_000) * rates.inputPerM
  const outputCost = (completionTokens / 1_000_000) * rates.outputPerM
  const theoreticalCost = inputCost + outputCost
  return {
    model: modelId,
    promptTokens,
    completionTokens,
    totalTokens,
    inputPerM: rates.inputPerM,
    outputPerM: rates.outputPerM,
    inputCostCny: Number(inputCost.toFixed(6)),
    outputCostCny: Number(outputCost.toFixed(6)),
    theoreticalCostCny: Number(theoreticalCost.toFixed(6)),
    // 兼容旧字段名
    totalCostCny: Number(theoreticalCost.toFixed(6)),
    // 实际应付口径：PoC 无法直接拉取阿里云实时账单，必须明确标注待控制台核实
    actualPayableCny: null,
    actualPayableStatus: 'free_tier_unverified',
    actualPayableLabel: '免费额度优先抵扣（实际账单待阿里云控制台核实）',
  }
}
