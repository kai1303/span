import test from 'node:test'
import assert from 'node:assert/strict'
import { parseChart } from '../src/design-system/replies/chart.ts'
import { replyLink } from '../src/design-system/replies/replyLink.ts'
import { markAgentQuotes } from '../src/design-system/replies/quotes.ts'

const spec = {
  version: 1,
  chartType: 'bar',
  meta: { title: 'Completed' },
  xKey: 'week',
  data: [
    { week: 'W1', n: 2 },
    { week: 'W2', n: 0 },
  ],
  series: [{ dataKey: 'n', label: 'Completed' }],
}
const chart = (patch) => parseChart(JSON.stringify({ ...spec, ...patch }))
test('render only bounded charts with consistent fields and numbers', () => {
  assert.equal(chart({}).data[1].n, 0)
  assert.equal(chart({ chartType: 'area', data: [...spec.data, { week: 'W3', n: null }] }).data[2].n, null)
  for (const invalid of [
    { xKey: 'constructor' },
    { xKey: '__proto__' },
    { xKey: 'week[0]' },
    { xKey: 'n' },
    { chartType: 'unknown' },
    { chartType: 'scatter' },
    { data: Array(25).fill(spec.data[0]) },
    { data: [{ week: '1', n: '3' }] },
    { data: [{ week: '1', n: 1e70 }] },
    { chartType: 'pie', data: [{ week: 'W1', n: -5 }] },
    { series: [...spec.series, ...spec.series] },
  ]) {
    assert.equal(chart(invalid), undefined)
  }
  assert.equal(parseChart('{"version":'), undefined)
  assert.equal(parseChart(' '.repeat(16001) + JSON.stringify(spec)), undefined)
})
test('reply links isolate external pages and keep workspace routes local', () => {
  assert.deepEqual(replyLink('#/projects/migrate'), { href: '#/projects/migrate' })
  assert.equal(replyLink('https://example.com').rel, 'noopener noreferrer')
  for (const url of [
    'data:text/html,x',
    'javascript:alert(1)',
    'file:///private',
    '//example.org',
    'https://user@example.org',
    '/api/v1/private',
  ])
    assert.equal(replyLink(url), undefined)
})
test('only flag parsed callout markers and keep examples intact', () => {
  const text = (value) => ({ type: 'text', value })
  const node = (tagName, ...children) => ({ type: 'element', tagName, children, properties: {} })
  const quote = node('blockquote', node('p', text('[!WARNING]\nCheck status')))
  const example = node('pre', node('code', text('[!ERROR]\nExample')))
  const cards = node(
    'blockquote',
    node('p', text('[!CAROUSEL] Options')),
    node('ul', node('li', node('strong', text('Option')), text(' Details'))),
  )
  markAgentQuotes()({ children: [example, quote, cards] })
  assert.equal(quote.properties.dataSpaceAlert, 'warning')
  assert.equal(quote.children[0].children[0].value, 'Check status')
  assert.equal(example.children[0].children[0].value, '[!ERROR]\nExample')
  assert.deepEqual(cards.data.spaceCarousel.cards, [{ id: '1', title: 'Option', body: 'Details' }])
})
