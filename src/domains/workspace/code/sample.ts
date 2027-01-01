import type { CodeGraph, SourceFile } from './graph'

export const demoRepository = { id: 'checkout-api', name: 'checkout-api', github: null, sessions: [] }
type Definition = [name: string, file: string, line: number, calls: number[]]
const modules: [string, string, Definition[]][] = [
  [
    'orders',
    'orders',
    [
      ['submitOrder', 'checkout', 42, [4, 5, 8, 12, 13]],
      ['retryOrder', 'retry', 31, [0, 6]],
      ['cancelOrder', 'cancel', 17, [9, 14]],
      ['listOrders', 'list', 39, [15]],
    ],
  ],
  [
    'cart',
    'storefront',
    [
      ['validateCart', 'validate', 12, [7]],
      ['getTotal', 'totals', 8, [6]],
      ['applyPromo', 'promo', 67, []],
      ['checkStock', 'stock', 32, []],
    ],
  ],
  [
    'payments',
    'payments',
    [
      ['chargeCard', 'card', 87, [10, 11]],
      ['refund', 'refund', 41, [11]],
      ['getToken', 'token', 72, []],
      ['authorize', 'gateway', 32, []],
    ],
  ],
  [
    'storage',
    'platform',
    [
      ['saveOrder', 'store', 24, [15]],
      ['logPayment', 'events', 97, []],
      ['setStatus', 'update', 12, [15]],
      ['findOrder', 'query', 15, []],
    ],
  ],
  [
    'tests',
    'quality',
    [
      ['checkoutTest', 'checkout.test', 64, [0]],
      ['paymentTest', 'card.test', 19, [8]],
      ['refundTest', 'refund.test', 26, [2, 9]],
      ['cartTest', 'cart.test', 28, [4, 5]],
    ],
  ],
  [
    'http',
    'api',
    [
      ['postOrder', 'orders', 18, [0]],
      ['getOrders', 'orders', 51, [3]],
      ['retryJob', 'jobs', 9, [1]],
      ['deleteOrder', 'orders', 93, [2]],
    ],
  ],
]
function exampleFiles() {
  const files = new Map<string, SourceFile>()
  const paths: string[] = []
  for (const [module, owner, definitions] of modules) {
    for (const [name, file, line, calls] of definitions) {
      const path = 'src/' + module + '/' + file + '.ts'
      const source: SourceFile = files.get(path) ?? {
        path,
        owners: ['@' + owner],
        imports: [],
        symbols: [],
        partial: false,
        unresolved: 0,
      }
      source.symbols.push({
        id: paths.length,
        name,
        line,
        column: 1,
        kind: 'function',
        test: module === 'tests',
        calls,
      })
      paths.push(path)
      files.set(path, source)
    }
  }
  for (const file of files.values())
    file.imports = [...new Set(file.symbols.flatMap((s) => s.calls.map((i) => paths[i])))].filter(
      (p) => p !== file.path,
    )
  files.get('src/storage/store.ts')!.symbols.push({
    id: paths.length,
    name: 'Order',
    fields: [{ name: 'payment', line: 6, owner: paths.length, optional: false, reference: 'Payment' }],
    kind: 'interface',
    line: 3,
    column: 18,
    calls: [],
    test: false,
  })
  files.get('src/payments/card.ts')!.symbols.push({
    id: paths.length + 1,
    name: 'Payment',
    kind: 'type',
    line: 5,
    column: 13,
    calls: [],
    test: false,
  })
  return [...files.values()]
}
export const demoCode: CodeGraph = {
  commit: '8fa72cd',
  partialOwners: false,
  skipped: 0,
  files: exampleFiles(),
}
