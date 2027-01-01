import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { suggestions, complete } from '../src/domains/workspace/search/suggestions.ts'
import { parseSearch } from '../src/domains/workspace/search/operators.ts'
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

test('a strong match beats workflow priority, active work breaks a relevance tie', () => {
  const ids = (score) =>
    results(index, 'checkout', defaults, 'All', false, [
      { id: 'patch', _rankingScore: score },
      { id: 'review', _rankingScore: 0.99 },
    ]).hits.map((h) => h.entry.row.id)
  assert.deepEqual(ids(0.56), ['review', 'patch'])
  assert.deepEqual(ids(0.99), ['patch', 'review'])
})

test('Knowledge searches reviewed evidence, relationships and aliases, with no review drafts or private descendants', async () => {
  const { knowledgeMap } = await import('../src/domains/workspace/knowledgeMap.ts')
  const { knowledgeResults, projectKnowledge } = await import('../src/domains/workspace/search/knowledge.ts')
  const claim = {
    id: 'invoice',
    app: 'documents',
    url: '#/documents/manual',
    title: 'Receipts',
    approved: true,
    subject: 'Checkout rollback',
    subjectId: 'review',
    relation: 'ownedBy',
    object: 'Maya Chen',
    objectId: 'maya',
    quote: 'Handling chargebacks safely',
  }
  const alias = {
    ...claim,
    id: 'alias',
    subjectId: undefined,
    objectId: undefined,
    subject: 'Northwind',
    canonicalSubject: 'Payments SDK',
    object: 'Payments architecture',
    relation: 'custom',
    pattern: { from: 'library', verb: 'implements', to: 'requirement' },
    definition: { status: 'certified', aliases: ['realizes'] },
  }
  const model = knowledgeMap(
    [
      ...items,
      row('candidate', 'secret', 'Hidden applicant'),
      row('document', 'child', 'Hidden child', { sourceId: 'secret' }),
      row('document', 'other-doc', 'Document', { body: 'Private body' }),
    ],
    [
      claim,
      alias,
      { ...claim, approved: false, id: 'draft', quote: 'Hidden draft' },
      { ...claim, temporalStatus: 'past', id: 'expired', quote: 'Hidden past' },
    ],
  )
  const projection = projectKnowledge(model)
  assert.doesNotMatch(JSON.stringify(projection.rows), /Hidden|Private body|#\/documents/)
  const find = (text) => knowledgeResults(model, projection, text).map((h) => h.node.id)
  assert.equal(find('who owns Checkout rollback?')[0], 'maya')
  assert.ok(find('chargebacks').includes('evidence:invoice'))
  assert.ok(find('Northwind').some((id) => model.entries.get(id).label === 'Payments SDK'))
  assert.ok(find('realizes').includes('evidence:alias'))
  assert.notEqual(await projection.digest(), await projectKnowledge(knowledgeMap(items, [])).digest())
  const id = find('Northwind')[0]
  assert.equal(readRoute('#/knowledge?node=' + encodeURIComponent(id)).page.knowledgeNode, id)
})

test('operators combine with keywords, exact phrases, tabs and manual filters', () => {
  const parsed = parseSearch(
    'checkout type:task is:closed assignee:"Maya Chen" project:"Green release" label:reliability',
    index.choices,
    defaults,
    '',
  )
  assert.equal(parsed.error, '')
  assert.equal(parsed.text, 'checkout')
  assert.deepEqual(ids(parsed.text, parsed.filters), ['review'])
  const query = parseSearch(
    '"is:open project:green" https://host:1234 TYPE:Task status:in-progress',
    index.choices,
    defaults,
    '',
  )
  assert.equal(query.text, '"is:open project:green" https://host:1234')
  assert.deepEqual(ids('', query.filters), ['other'])
  const mine = parseSearch('assignee:me', index.choices, defaults, 'maya')
  assert.deepEqual(ids('', mine.filters), ['review'])
  const personal = parseSearch('assignee:me is:open type:task', index.choices, defaults, '')
  assert.deepEqual(ids('', personal.filters).sort(), ['other', 'patch'])
  assert.deepEqual(ids('', parseSearch('person:maya is:open', index.choices, defaults, '').filters), [
    'patch',
  ])
  const graph = parseSearch('type:Service domain:operations', index.choices, defaults, '', true)
  assert.deepEqual(graph.filters, { nodeType: 'service', domain: 'Operations' })
})

test('operator dates cover local calendar days and invalid input does not broaden results', () => {
  const parse = (text) => parseSearch(text, index.choices, { ...defaults, status: 'Completed' }, '')
  const { filters } = parse('after:2024-02-29 before:2024-03-01')
  assert.equal(filters.after, new Date(2024, 1, 29).getTime())
  assert.equal(filters.before, new Date(2024, 2, 1).getTime())
  const sample = searchIndex([
    row('issue', 'from', 'start', { status: 'Completed', updated: filters.after }),
    row('issue', 'until', 'end', { status: 'Completed', updated: filters.before }),
  ])
  assert.deepEqual(
    results(sample, '', filters, 'All').hits.map((h) => h.entry.row.id),
    ['from'],
  )
  for (const q of [
    'before:2026-02-29',
    'after:2025-01-01 before:2025-01-01',
    'type:candidate',
    'is:open is:closed',
    'status:planned',
    'assignee:unknown',
    'project:"Green release',
    'label:',
    'type:task type:project',
    'domain:People',
  ])
    assert(parse(q).error, q)
  assert(parseSearch('assignee:me', index.choices, defaults, 'deleted').error)
  assert(parseSearch('is:open', index.choices, defaults, '', true).error)
})

test('operator fallback distinguishes incident resolution, priorities, pinned and unassigned work', () => {
  const sample = searchIndex([
    row('incident', 'live', 'Live', { incident: {}, priority: 'High', pinned: true }),
    row('incident', 'old', 'Old', { incident: { resolvedAt: 7 } }),
    row('document', 'doc', 'Guide'),
  ])
  const find = (q) =>
    results(sample, '', parseSearch(q, sample.choices, defaults, '').filters, 'All').hits.map(
      (h) => h.entry.row.id,
    )
  assert.deepEqual(find('type:incident is:open is:pinned priority:high'), ['live'])
  assert.deepEqual(find('is:closed assignee:none'), ['old'])
})

const suggest = (text, options = {}, pos = text.length) =>
  suggestions(text, pos, { choices: index.choices, filters: defaults, today: '2024-03-01', ...options })
const inserts = (text, options) => suggest(text, options)?.options.map((o) => o.insert) ?? []

test('operator menu follows the active scope and excludes used and conflicting filters', () => {
  assert.deepEqual(inserts(':'), [
    'type:',
    'is:',
    'assignee:',
    'person:',
    'status:',
    'project:',
    'label:',
    'priority:',
    'updated:',
    'before:',
    'after:',
  ])
  assert.equal(suggest('issues proj').mode, 'prefix')
  assert.deepEqual(inserts('issues proj'), ['project:'])
  assert.deepEqual(inserts('is:open is:'), ['is:pinned', 'is:unassigned'])
  assert.deepEqual(inserts('type:task :ty'), [])
  assert.deepEqual(inserts(':pr', { filters: { ...defaults, project: 'green' } }), ['priority:'])
  const graph = { nodeTypes: ['project', 'team member'] }
  assert.deepEqual(inserts(':', graph), ['type:', 'domain:'])
  assert.deepEqual(inserts('type:te', graph), ['type:"team member"'])
  assert.equal(inserts('domain:op', graph)[0], 'domain:Operations')
  assert.deepEqual(inserts('assignee:', graph), [])
  assert.deepEqual(inserts('@ma', graph), [])
  assert.deepEqual(inserts('type:candidate'), [])
  assert.deepEqual(inserts('type:position'), [])
})

test('operator values round trip through search, including quotes, dates and ambiguous names', () => {
  for (const operator of inserts(':')) {
    const menu = suggest(operator)
    assert(menu, operator)
    for (const item of menu.options) {
      const { text } = complete(operator, menu, item)
      assert.equal(parseSearch(text, index.choices, defaults, '').error, '', text)
      assert.equal(suggest(text), undefined, text)
    }
  }
  assert.deepEqual(inserts('project:"green re'), ['project:"Green release"'])
  assert.deepEqual(inserts('assignee:ch'), ['assignee:"Maya Chen"'])
  assert.deepEqual(inserts('status:in-p'), ['status:in-progress'])
  assert.deepEqual(inserts('label:rel'), ['label:Reliability'])
  assert.deepEqual(inserts('after:yest'), ['after:yesterday'])
  assert.deepEqual(inserts('after:2024-02-29 before:'), [
    'before:today',
    'before:tomorrow',
    'before:this-month',
  ])
  assert.deepEqual(inserts('after:yesterday before:'), inserts('after:2024-02-29 before:'))
  assert.deepEqual(inserts('updated:7d :be'), [])
  assert.deepEqual(inserts('before:today :up'), [])
  const { choices } = searchIndex([
    ...items,
    row('person', 'other-maya', 'Maya Chen'),
    row('project', 'quote', 'Team "A"'),
  ])
  assert.deepEqual(inserts('person:ma', { choices }), ['person:maya', 'person:other-maya'])
  const [text] = inserts('project:team', { choices })
  assert.equal(parseSearch(text, choices, defaults, '').filters.project, 'quote')
})

test('suggestions preserve surrounding text, respect the input length, and ignore emails and phrases', () => {
  const raw = 'api assignee:ma is:open'
  const menu = suggest(raw, {}, 'api assignee:ma'.length)
  assert.deepEqual(complete(raw, menu, menu.options[0]), {
    text: 'api assignee:"Maya Chen" is:open',
    caret: 'api assignee:"Maya Chen"'.length,
  })
  for (const text of [
    '"type:ta',
    '“project:gr”',
    '"find me @ma',
    'someone@ma',
    'http://example.org',
    'type:task ',
    'not:known',
    'x'.repeat(508) + ' ass',
  ])
    assert.equal(suggest(text), undefined, text)
  assert.equal(suggest('api @ma').options[0].choice.value, 'maya')
})

const onDay = (query, today) => parseSearch(query, index.choices, defaults, '', false, today)
function range(query, today, start, end) {
  const parsed = onDay(query, today)
  assert.equal(parsed.error, '', query)
  assert.equal(parsed.filters.after, new Date(start + 'T00:00:00').getTime(), query)
  assert.equal(parsed.filters.before, new Date(end + 'T00:00:00').getTime(), query)
  return parsed
}

test('saved relative dates roll forward while absolute dates keep the same local bounds', () => {
  const raw = 'checkout type:task updated:7d'
  const first = range(raw, '2024-03-01', '2024-02-24', '2024-03-02')
  const next = range(raw, '2024-03-02', '2024-02-25', '2024-03-03')
  assert.equal(next.text, 'checkout')
  assert.equal(next.filters.kind, 'issue')
  const sample = searchIndex([
    row('issue', 'old', 'Checkout', { updated: first.filters.after - 1 }),
    row('issue', 'expires', 'Checkout', { updated: first.filters.after }),
    row('issue', 'new', 'Checkout', { updated: first.filters.before }),
    row('issue', 'current', 'Checkout', { updated: first.filters.before - 1 }),
  ])
  const find = (parsed) =>
    results(sample, parsed.text, parsed.filters, 'Tasks')
      .hits.map((h) => h.entry.row.id)
      .sort()
  assert.deepEqual(find(first), ['current', 'expires'])
  assert.deepEqual(find(next), ['current', 'new'])
  for (const today of ['2024-03-01', '2024-03-02'])
    range('after:2024-02-24 before:2024-03-02', today, '2024-02-24', '2024-03-02')
})

test('calendar windows include leap days and honor local midnight across daylight saving changes', () => {
  range('updated:"last 7 days"', '2024-03-11', '2024-03-05', '2024-03-12')
  range('updated:1w', '2024-11-04', '2024-10-29', '2024-11-05')
  range('updated:today', '2024-03-10', '2024-03-10', '2024-03-11')
  range('updated:yesterday', '2024-03-01', '2024-02-29', '2024-03-01')
  range('updated:last-week', '2024-01-01', '2023-12-25', '2024-01-01')
  range('updated:this-week', '2024-01-07', '2024-01-01', '2024-01-08')
  range('updated:last-month', '2024-03-02', '2024-02-01', '2024-03-01')
  range('updated:this-month', '2024-12-19', '2024-12-01', '2025-01-01')
  range('after:7d before:today', '2024-03-01', '2024-02-23', '2024-03-01')
  range('after:-2w before:yesterday', '2024-03-01', '2024-02-16', '2024-02-29')
  range('after:this-month before:tomorrow', '2024-02-29', '2024-02-01', '2024-03-01')
})

test('date suggestions keep the expression, preview current dates and reject ambiguous ranges', () => {
  assert.deepEqual(inserts('updated:'), ['updated:7d', 'updated:30d', 'updated:today'])
  assert.deepEqual(inserts('updated:week'), ['updated:this-week', 'updated:last-week'])
  assert.deepEqual(inserts('updated:month'), ['updated:this-month', 'updated:last-month'])
  assert.deepEqual(inserts('updated:14'), ['updated:14d'])
  const week = suggest('updated:').options.find((o) => o.label === 'Last 7 days')
  assert.equal(week.insert, 'updated:7d')
  assert.equal(week.hint, 'Feb 24 – Mar 1')
  assert.equal(suggest('before:yest').options[0].hint, '2024-02-29')
  for (const q of [
    'updated:0d',
    'updated:7x',
    'updated:-7d',
    'updated:2025-02-29',
    'updated:9999-12-31',
    'updated:7d after:2024-01-01',
    'before:today updated:7d',
    'after:today before:yesterday',
    'before:0w',
  ])
    assert(onDay(q, '2024-03-01').error, q)
})

test('snippets choose a dense paragraph, including when the title already contains the query', () => {
  const article = row('document', 'guide', 'Payment timeout', {
    summary: 'Payment configuration details',
    body:
      'A timeout can be configured.\n' +
      'Other notes. '.repeat(90) +
      '\nRetry once if a payment provider timeout exceeds five seconds.',
    comments: [{ body: 'Team discussion about payment.' }],
  })
  const entry = searchIndex([article]).search('payment timeout')[0].entry
  assert.equal(
    excerpt(entry, ['payment', 'timeout']),
    'Retry once if a payment provider timeout exceeds five seconds.',
  )
  const long = row('document', 'long', 'Migration', {
    body: '🌲'.repeat(250) + ' payment timeout ' + '🌻'.repeat(400),
  })
  const hit = searchIndex([long]).search('payment timeout')[0]
  const text = excerpt(hit.entry, ['payment', 'timeout'])
  assert.match(text, /payment timeout/)
  assert(text.length <= 170 && text.isWellFormed())
  assert.equal(excerpt(entry, []), undefined)
})

test('semantic offsets use only the matching visible text and Knowledge highlights reviewed passages', async () => {
  const { snippet } = await import('../src/domains/workspace/search/snippets.ts')
  const prefix = '🌍 Garden inventory'
  const section = 'Declined card transactions require review.'
  const start = prefix.length + 1
  assert.equal(snippet([prefix, section], ['credit', 'denied'], [start, start + section.length]), section)
  assert.equal(snippet([prefix], ['denied'], [start, start + section.length]), undefined)
  const { knowledgeMap } = await import('../src/domains/workspace/knowledgeMap.ts')
  const { projectKnowledge, knowledgeResults } = await import('../src/domains/workspace/search/knowledge.ts')
  const model = knowledgeMap(items, [])
  const projection = projectKnowledge(model)
  projection.rows[0][2] = [
    'Payment notes',
    'Network timeout limits',
    'Check the payment timeout on the gateway.',
  ]
  const [hit] = knowledgeResults(model, projection, 'payment timeout', [{ id: '0', _rankingScore: 1 }])
  assert.equal(hit.detail, 'Check the payment timeout on the gateway.')
  assert.deepEqual(hit.terms, ['payment', 'timeout'])
  assert.deepEqual(
    knowledgeResults(model, projection, 'payment timeout', [{ id: '9999', _rankingScore: 1 }]),
    [],
  )
})

test('recent opens can break close ties without defeating exact IDs, strong matches or newest sort', () => {
  const list = searchIndex([
    row('issue', 'release', 'Plans', { updated: 1 }),
    row('issue', 'exact', 'Release', { updated: 2 }),
    row('issue', 'recent', 'Release checklist', { updated: 3, status: 'Completed' }),
    row('issue', 'active', 'Release notes', { updated: 4, status: 'Planned' }),
  ])
  const find = (recent, score = 0.8, newest = false) => {
    const matches = ['release', 'exact', 'recent', 'active'].map((id) => ({
      id,
      _rankingScore: id === 'recent' ? score : 0.8,
    }))
    return results(list, 'release', defaults, 'All', newest, matches, false, recent).hits.map(
      (h) => h.entry.row.id,
    )
  }
  assert.deepEqual(find([]), ['release', 'exact', 'active', 'recent'])
  assert.deepEqual(find(['recent']), ['release', 'exact', 'recent', 'active'])
  assert.deepEqual(find(['recent'], 0.6), find([]))
  assert.deepEqual(find(['recent'], 0.8, true), ['active', 'recent', 'exact', 'release'])
})

test('page cache expires, evicts old pages and rejects other graph projections', async () => {
  const { pageCache } = await import('../src/domains/workspace/search/pageCache.ts')
  const cache = pageCache(2, 100)
  const graph = {}
  const page = { matches: [{ id: '0', _rankingScore: 1 }], total: 1, counts: { All: 1 } }
  cache.put('a', page, graph, 0)
  assert.equal(cache.get('a', graph, 99), page)
  assert.equal(cache.get('a', graph, 100), undefined)
  assert.equal(cache.get('a', {}, 1), undefined)
  assert.equal(cache.get('a', undefined, 1), undefined)
  cache.put('b', page, undefined, 1)
  cache.put('c', page, undefined, 2)
  assert.equal(cache.get('a', graph, 3), undefined)
  assert.equal(cache.get('b', undefined, 3), page)
  cache.remove('b')
  assert.equal(cache.get('b', undefined, 4), undefined)
})
