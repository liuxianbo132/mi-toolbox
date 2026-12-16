// 商品条码数据库预留接口（PoC 阶段暂不接入付费条码服务）

export class BarcodeLookupProvider {
  async lookup(_barcode) {
    throw new Error('Not implemented')
  }
}

export class ReservedNoopBarcodeProvider extends BarcodeLookupProvider {
  async lookup(barcode) {
    const cleaned = typeof barcode === 'string' ? barcode.trim() : ''
    if (!cleaned) {
      return { queried: false, matched: false, source: 'reserved-noop', item: null }
    }
    return {
      queried: true,
      matched: false,
      source: 'reserved-noop',
      barcode: cleaned,
      note: '条码库接口已预留，PoC 阶段暂未接入外部付费条码服务',
      item: null,
    }
  }
}

export function createBarcodeProvider() {
  return new ReservedNoopBarcodeProvider()
}
