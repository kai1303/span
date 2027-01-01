import { conceptLimit } from './scope.ts'
import type { Architecture, Concept, Relation } from './understanding'

const nodes: [string, Concept['kind'], string, number[]][] = [
  [
    'Place order',
    'Workflow',
    'Validates a cart, calculates its total, charges a card and saves the order.',
    [0, 20, 16],
  ],
  ['Shopping cart', 'Domain', 'Checks stock and calculates the total after promotions.', [4, 5, 6, 7]],
  ['Payments', 'Domain', 'Charges a card or issues a refund through the payment gateway.', [8, 9, 17]],
  ['Payment gateway', 'Infrastructure', 'Supplies tokens and handles authorization requests.', [10, 11]],
  ['Order records', 'Data', 'Stores, retrieves and updates order records.', [12, 14, 15]],
  ['Cancel order', 'Workflow', 'Requests a refund and changes the order status.', [2, 23, 18]],
  ['Retry order', 'Service', 'Retries checkout and applies a promotion.', [1, 22]],
  ['Payment log', 'Data', 'Records payment activity during checkout.', [13]],
]
const links: [number, number, string, Relation['confidence']][] = [
  [0, 1, 'validates', 'high'],
  [0, 2, 'requests a charge', 'high'],
  [0, 4, 'saves', 'high'],
  [0, 7, 'records payment', 'medium'],
  [2, 3, 'requests authorization', 'high'],
  [5, 2, 'requests a refund', 'high'],
  [5, 4, 'updates status', 'high'],
  [6, 0, 'retries', 'high'],
  [6, 1, 'applies a promotion', 'medium'],
]
export function exampleModels(graph: Architecture) {
  if (graph.nodes.some((n) => n.kind === 'Domain model')) return '{"nodes":[],"links":[]}'
  const id = graph.nodes.length
  return JSON.stringify({
    nodes: [
      {
        name: 'Order',
        kind: 'Domain model',
        summary:
          'A purchase with an identity, status and payment. Checkout creates the order and storage retrieves it.',
        evidence: [24, 0, 12, 15],
      },
      {
        name: 'Payment',
        kind: 'Domain model',
        summary: 'A charge associated with an order.',
        evidence: [25, 8],
      },
    ],
    links: [
      { from: 0, to: id, relation: 'creates', confidence: 'high' },
      { from: 2, to: id + 1, relation: 'authorizes', confidence: 'high' },
      { from: id, to: 4, relation: 'stored in', confidence: 'medium' },
    ],
  })
}
export function exampleMap() {
  return JSON.stringify({
    nodes: nodes.map(([name, kind, summary, evidence]) => ({ name, kind, summary, evidence })),
    links: links.map(([from, to, relation, confidence]) => ({ from, to, relation, confidence })),
  })
}
export function exampleReply(query: string, graph: Architecture) {
  const q = query.toLowerCase()
  const id = /cancel|refund/.test(q)
    ? 5
    : /retry/.test(q)
      ? 6
      : /checkout|order/.test(q)
        ? 0
        : /payment|charge|card/.test(q)
          ? 2
          : graph.nodes.findIndex((n) => q.includes(n.name.toLowerCase()))
  if (id < 0)
    return {
      answer: 'This offline example covers checkout, refunds and retries. Try “How do refunds work?”',
      nodes: [],
    }
  const node = graph.nodes[id]
  return { answer: node.summary, nodes: [id, ...graph.links.filter((l) => l.from === id).map((l) => l.to)] }
}

// Offline discoveries use the same additive response format as the live agent.
export function exampleDiscovery(
  graph: Architecture,
  focus: number,
  sent: Set<number>,
  focusSymbol?: number,
) {
  const order = graph.nodes.findIndex((n) => n.kind === 'Domain model' && n.evidence[0] === 24)
  const payment = graph.nodes.findIndex((n) => n.kind === 'Domain model' && n.evidence[0] === 25)
  if (
    graph.nodes.length < conceptLimit &&
    order < 0 &&
    focus === 4 &&
    sent.has(24) &&
    (focusSymbol === undefined || focusSymbol === 12)
  ) {
    return JSON.stringify({
      nodes: [
        {
          name: 'Order',
          kind: 'Domain model',
          summary: 'A stored purchase with its status and payment.',
          evidence: sent.has(12) ? [24, 12] : [24],
        },
      ],
      links: [{ from: focus, to: graph.nodes.length, relation: 'stores', confidence: 'high' }],
    })
  }
  if (focus === order && sent.has(24) && sent.has(25)) {
    if (payment >= 0) return JSON.stringify({ nodes: [], ...JSON.parse(exampleRelationships(graph)) })
    if (graph.nodes.length < conceptLimit)
      return JSON.stringify({
        nodes: [
          {
            name: 'Payment',
            kind: 'Domain model',
            summary: 'The charge recorded for an order.',
            evidence: [25],
          },
        ],
        links: [
          { from: order, to: graph.nodes.length, field: 'payment', relation: 'has', confidence: 'high' },
        ],
      })
  }
  if (graph.nodes[focus].kind === 'Domain model') return '{"nodes":[],"links":[]}'
  const examples: [number, number, string, string, string][] = [
    [0, 5, 'Order pricing', 'Calculates the total for checkout.', 'calculates'],
    [5, 6, 'Promotion rules', 'Applies promotions when calculating the total.', 'applies'],
    [4, 7, 'Stock checks', 'Checks inventory during cart validation.', 'checks'],
    [8, 11, 'Card authorization', 'Requests authorization when charging a card.', 'requests'],
    [2, 9, 'Refund processing', 'Issues the refund for a canceled order.', 'requests'],
  ]
  const match = examples.find(
    ([seed, id, name]) =>
      (focusSymbol === undefined ? graph.nodes[focus].evidence.includes(seed) : focusSymbol === seed) &&
      sent.has(id) &&
      !graph.nodes.some((n) => n.name === name),
  )
  if (!match || graph.nodes.length >= conceptLimit) return '{"nodes":[],"links":[]}'
  const [, id, name, summary, relation] = match
  return JSON.stringify({
    nodes: [{ name, kind: 'Workflow', summary, evidence: [id] }],
    links: [{ from: focus, to: graph.nodes.length, relation, confidence: 'medium' }],
  })
}

export function exampleRelationships(graph: Architecture) {
  const from = graph.nodes.findIndex((n) => n.kind === 'Domain model' && n.evidence[0] === 24)
  const to = graph.nodes.findIndex((n) => n.kind === 'Domain model' && n.evidence[0] === 25)
  return JSON.stringify({
    links: graph.links.some((l) => l.from === from && l.to === to)
      ? []
      : [{ from, to, field: 'payment', relation: 'has', confidence: 'high' }],
  })
}

export function exampleModule(graph: Architecture, sent: Set<number>) {
  const nodes = [
    { name: 'Order', kind: 'Domain model', summary: 'A purchase with a status and payment.', evidence: [24] },
    { name: 'Payment', kind: 'Domain model', summary: 'A charge associated with an order.', evidence: [25] },
  ].filter(
    (n) =>
      sent.has(n.evidence[0]) &&
      !graph.nodes.some((old) => old.kind === 'Domain model' && old.evidence[0] === n.evidence[0]),
  )
  return JSON.stringify({ nodes, links: [] })
}
