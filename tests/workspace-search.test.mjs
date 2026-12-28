import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { defaults, excerpt, results, searchIndex } from '../src/domains/workspace/search/query.ts'
import { createShortcutReader } from '../src/shell/shortcuts.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'

const row = (kind, id, title, fields = {}) => ({ ...draftItem(kind), id, title, ...fields })
const items = [
  row('issue', 'review', 'Checkout rollback', {
    status: 'Completed',
    updated: 4,
    owner: 'maya',
    projectId: 'green',
    labels: ['Reliability'],
    comments: [{ body: 'Guard the payment gateway' }],
  }),
  row('issue', 'patch', 'Checkout patch', {
    status: 'Planned',
    updated: 1,
    people: ['maya'],
    projectId: 'green',
  }),
  row('issue', 'other', 'Update', { status: 'In Progress', body: 'Checkout', updated: 8 }),
  row('person', 'maya', 'Maya Chen'),
  row('project', 'green', 'Green release'),
  row('document', 'manual', 'Guide', { body: 'Payment traffic through gateway', summary: 'design notes' }),
  row('link', 'handbook', 'Support', { body: 'https://example.org/guide' }),
]
const index = searchIndex(items)
const ids = (query, filters = {}, tab = 'All', newest = false) =>
  results(index, query, { ...defaults, ...filters }, tab, newest).hits.map((h) => h.entry.row.id)

test('indexed search supports title prefixes, typos, exact IDs and quoted phrases within a field', () => {
  assert.deepEqual(ids('taskreview'), ['review'])
  assert.equal(ids('TASK-REVIEW')[0], 'review')
  assert.deepEqual(ids('rollb'), ['review'])
  assert.deepEqual(ids('rollbck'), ['review'])
  assert.deepEqual(ids('"rollbck"'), [])
  assert.deepEqual(ids('“payment gateway”'), ['review'])
  assert.deepEqual(ids('payment gateway').sort(), ['manual', 'review'])
  assert.deepEqual(ids('"notes payment"'), [])
  const match = index.search('paymnt rollback')[0]
  assert.match(excerpt(match.entry, match.terms), /payment gateway/)
})

test('relevance prioritizes titles and active work, latest ordering uses saved timestamps', () => {
  assert.deepEqual(ids('checkout'), ['patch', 'review', 'other'])
  assert.deepEqual(ids('checkout', {}, 'All', true), ['other', 'review', 'patch'])
  assert.deepEqual(ids('checkout "green release" maya'), ['patch', 'review'])
  assert.deepEqual(ids('design', {}, 'Documents'), ['manual'])
  assert.deepEqual(ids('', {}, 'Documents').sort(), ['handbook', 'manual'])
})

test('filters and tab totals agree on linked people, projects, labels and workflow stages', () => {
  const filters = { person: 'maya', project: 'green', label: 'Reliability', status: 'Completed' }
  assert.deepEqual(ids('checkout', filters), ['review'])
  assert.deepEqual(ids('taskreview', { ...filters, status: 'Planned' }), [])
  assert.deepEqual(ids('', { person: 'maya', status: 'Planned' }), ['patch'])
  assert.deepEqual(ids('maya', { status: 'Backlog' }), [])
  assert.deepEqual(results(index, 'green', defaults, 'Tasks').counts, {
    All: 3,
    Tasks: 2,
    Projects: 1,
    Documents: 0,
  })
})

test('index excludes Hiring, its linked titles, and attachment contents and refreshes with the snapshot', () => {
  const old = row('document', 'doc', 'Before', { sourceId: 'cv', attachments: [{ base64: 'privateblob' }] })
  const first = searchIndex([
    old,
    row('candidate', 'cv', 'Secret applicant', { labels: ['Secret'] }),
    row('position', 'job', 'Secret opening'),
  ])
  assert.equal(first.byId.size, 1)
  assert.deepEqual(first.search('secret'), [])
  assert.deepEqual(first.search('privateblob'), [])
  assert(!first.choices.some((o) => o.label === 'Secret'))
  const next = searchIndex([{ ...old, title: 'After' }])
  assert.equal(next.search('before').length, 0)
  assert.equal(next.search('after').length, 1)
  assert.equal(searchIndex([]).search('after').length, 0)
})

test('both roles route search independently of tasks, command menu and editable fields', () => {
  for (const route of [readRoute, contributorRoute]) {
    const { page } = route('#/search')
    assert.equal(page.key, 'search')
    assert.equal(routeFor(items[0], page), 'tasks/review')
  }
  const read = createShortcutReader()
  assert.equal(read({ key: '/' }, true), undefined)
  assert.equal(read({ key: '/' }, false), 'workspaceSearch')
  assert.equal(read({ key: 'k', metaKey: true }, false), 'search')
  read({ key: 'o', timeStamp: 0 }, false)
  assert.equal(read({ key: 'i', timeStamp: 100 }, false), 'quickTask')
})

test('Meilisearch candidates respect local visibility, stage filters, exact phrases and semantic scores', () => {
  const matches = [
    { id: 'missing', _rankingScore: 1 },
    { id: 'review', _rankingScore: 0.91 },
    { id: 'patch', _rankingScore: 0.7 },
  ]
  const rows = (query, filters = defaults) =>
    results(index, query, filters, 'All', false, matches, true).hits.map((h) => h.entry.row.id)
  assert.deepEqual(rows('transaction failure'), ['review', 'patch'])
  assert.deepEqual(rows('transaction failure', { ...defaults, status: 'Planned' }), ['patch'])
  assert.deepEqual(rows('"payment gateway"'), ['review'])
  assert.deepEqual(index.search('checkout', []), [])
})
