import assert from 'node:assert/strict'
import test from 'node:test'
import { articles, times, codeLanguage } from '../src/domains/workspace/blogs/model.ts'
import { postTopics, validTopic } from '../src/domains/workspace/blogs/topics.ts'
import { groupArticles, neighbors } from '../src/domains/workspace/blogs/feed.ts'
import { articleSnapshot } from '../src/domains/workspace/blogs/articleContext.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { agentContext, readingSource } from '../src/shell/agentContext.ts'
import { requestBody } from '../src/shell/agentClient.ts'
import { draftItem } from '../src/workspace.ts'

const library = {
  sources: [
    { name: 'Netflix', enabled: true },
    { name: 'Uber', enabled: false },
  ],
  posts: Object.fromEntries(
    [4, 5, 15, 16, 0, 8].map((minutes, i) => [
      'post' + i,
      {
        source: i === 5 ? 'Uber' : 'Netflix',
        title: 'Storage ' + i,
        published: i,
        minutes,
        saved: i >= 4,
        preview: { text: i === 2 ? 'Optimizing throughput with PostgreSQL' : '' },
      },
    ]),
  ),
}
const keys = (time = times[0], source = '', text = '') =>
  articles(library, source, time, text).map(([id]) => id)

const post = {
  title: 'Build cache',
  source: 'Uber',
  url: 'https://example.org/cache',
  excerpt: false,
  saved: true,
}
test('article context retains code and inline prose without image URLs, HTML or bookmark state', () => {
  const summary = articleSnapshot(
    post,
    [
      {
        tag: 'p',
        children: ['Use ', { tag: 'a', href: 'https://example.org/unrelated', children: ['a cache'] }, '.'],
      },
      { tag: 'pre', code: 'const hits = 42' },
      { tag: 'img', src: 'https://example.org/image' },
    ],
    0,
    '',
  )
  assert.equal(summary.partial, false)
  assert.match(summary.text, /Use a cache\./)
  assert.match(summary.text, /const hits = 42/)
  assert.doesNotMatch(JSON.stringify(summary), /unrelated|image|saved/)
  assert.equal(articleSnapshot({ ...post, excerpt: true }, ['preview'], 0, '').partial, true)
})

test('long articles use the current section and visible paragraph within the serialized budget', () => {
  const nodes = [
    { tag: 'h3', children: ['Repeated heading'] },
    'old '.repeat(1700),
    { tag: 'h3', children: [{ tag: 'strong', children: ['Repeated heading'] }] },
    { tag: 'pre', code: '"\\\n'.repeat(4000) },
    { tag: 'p', children: ['The visible sentence.'] },
    'end '.repeat(2000),
  ]
  const result = articleSnapshot(post, nodes, 2, 'The visible sentence.')
  assert.equal(result.partial, true)
  assert.equal(result.currentSection, 'Repeated heading')
  assert.match(result.visibleExcerpt, /The visible sentence/)
  assert.ok(JSON.stringify(result).length < 9000)
})

test('a question about another section favors its evidence in long articles', () => {
  const nodes = [
    { tag: 'p', children: ['Opening text. '.repeat(500)] },
    { tag: 'h2', children: ['Rollbacks'] },
    { tag: 'p', children: ['To reverse the rollout, route requests to the original shard.'] },
    { tag: 'p', children: ['The gateway waits for the replica quorum before switching back.'] },
    { tag: 'h2', children: ['Conclusion'] },
    { tag: 'p', children: ['Final paragraph. '.repeat(400)] },
  ]
  const result = articleSnapshot(post, nodes, 0, 'Opening text.', 'Why does the gateway wait for a quorum?')
  assert.match(result.excerpts[0], /replica quorum/)
  assert.ok(JSON.stringify(result).length <= 9000)
})

test('architecture questions include captions and prose from the same section within budget', () => {
  const nodes = [
    { tag: 'p', children: ['Opening text. '.repeat(500)] },
    { tag: 'h2', children: ['Ingestion'] },
    { tag: 'p', children: ['The system architecture uses one processor per partition to enrich records.'] },
    {
      tag: 'figure',
      children: [
        { tag: 'img', src: 'https://example.org/secret.png' },
        {
          tag: 'figcaption',
          children: [
            'One processor feeds ',
            { tag: 'em', children: ['both sinks'] },
            ' with the same record.',
          ],
        },
      ],
    },
    { tag: 'p', children: ['Final paragraph. '.repeat(400)] },
  ]
  const result = articleSnapshot(
    post,
    nodes,
    0,
    'Opening text.',
    'Draw a Mermaid architecture diagram of the system.',
  )
  assert.match(result.excerpts.join(' '), /one processor per partition/)
  assert.match(result.excerpts.join(' '), /feeds both sinks/)
  assert.doesNotMatch(JSON.stringify(result), /secret.png/)
  assert.ok(JSON.stringify(result).length <= 9000)
})

test('only the matching, attached reader supplies article text in EM and IC', () => {
  const route = {
    ...contributorRoute('#/blogs?article=abc'),
    role: 'ic',
    today: '2026-12-28',
    items: [{ ...draftItem('link'), id: 'elsewhere', title: 'Unrelated bookmark' }],
  }
  let reads = 0
  const view = {
    page: 'blogs',
    layout: 'Reader',
    article: {
      id: 'abc',
      title: post.title,
      publisher: post.source,
      snapshot: () => {
        reads++
        return articleSnapshot(post, ['Article body'], 0, '')
      },
    },
  }
  const source = readingSource(route, view)
  const query = { question: 'Summarize', attached: true, history: [] }
  assert.equal(requestBody({ ...source, role: undefined }, query).context, undefined)
  const feed = requestBody({ ...source, ...contributorRoute('#/blogs') }, query)
  assert.deepEqual(feed.context.records, [])
  assert.equal(reads, 0)
  const em = readingSource({ ...route, ...readRoute('#/blogs?article=abc'), role: 'em' }, view)
  for (const reader of [source, em]) {
    assert.equal(agentContext(reader).href, '#/blogs?article=abc')
    const { context } = requestBody(reader, query)
    assert.equal(context.currentView.role, reader.role)
    assert.equal(context.summary.text, 'Article body')
    assert.deepEqual(context.records, [])
    assert.doesNotMatch(JSON.stringify(context), /Unrelated bookmark/)
    assert.equal(requestBody(reader, { ...query, attached: false }).context, undefined)
    assert.equal(requestBody({ ...reader, example: true }, query).context, undefined)
    assert.equal(requestBody({ ...reader, ...readRoute('#/blogs?article=other') }, query).context, undefined)
  }
  assert.equal(reads, 2)
})

test('reader respects time boundaries and leaves unknown durations out of timed lists', () => {
  assert.deepEqual(keys(times[1]), ['post0'])
  assert.deepEqual(keys(times[2]), ['post2', 'post1'])
  assert.deepEqual(keys(times[3]), ['post3'])
})
test('automatic topics prioritize the headline, recognize boundaries and avoid speculative labels', () => {
  assert.deepEqual(postTopics({ title: 'Security for AI agents on Kubernetes' }), ['Security', 'AI & ML'])
  assert.deepEqual(
    postTopics({ title: 'Database mirroring', preview: { text: 'Our payments team uses Kafka.' } }),
    ['Databases'],
  )
  assert.deepEqual(postTopics({ title: 'What we learned', preview: { text: 'A new approach to hiring.' } }), [
    'Engineering culture',
  ])
  assert.deepEqual(postTopics({ title: 'Availability and reaction times' }), [])
  assert.equal(validTopic('AI & ML'), 'AI & ML')
  assert.equal(validTopic('constructor'), undefined)
})
test('topics compose with source, reading time and search', () => {
  const matches = (source, time, search) =>
    articles(library, source, time, search, 'Databases').map(([key]) => key)
  assert.deepEqual(matches('Netflix', times[2], 'throughput'), ['post2'])
  assert.deepEqual(matches('', times[1], ''), [])
  assert.deepEqual(matches('Uber', times[0], ''), [])
})
test('feed shows enabled publishers newest first and searches title, publisher and preview', () => {
  assert.deepEqual(keys(), ['post4', 'post3', 'post2', 'post1', 'post0'])
  assert.deepEqual(keys(undefined, 'Netflix', ' StorAGE 1 '), ['post1'])
  assert.deepEqual(keys(undefined, 'Uber'), [])
  assert.deepEqual(keys(undefined, '', 'netflix'), keys())
  assert.deepEqual(keys(undefined, '', 'throughput'), ['post2'])
})
test('date groups and reader navigation preserve feed order across month boundaries', () => {
  const rows = [2, 1, 0, -1].map((day) => [String(day), { published: new Date(2026, 2, day, 12).getTime() }])
  const groups = groupArticles(rows, '2026-03-02')
  assert.deepEqual(
    groups.slice(0, 2).map(([label]) => label),
    ['Today', 'Yesterday'],
  )
  assert.deepEqual(
    groups.map(([, entries]) => entries.length),
    [1, 1, 2],
  )
  const order = rows.map(([id]) => id)
  assert.deepEqual(neighbors(order, '1'), { previous: '2', next: '0' })
  assert.equal(neighbors(order, '2').previous, undefined)
  assert.equal(neighbors(order, '-1').next, undefined)
  assert.equal(neighbors(order, 'missing').next, undefined)
})
test('preserve declared languages and recognize common unlabeled snippets', () => {
  assert.equal(codeLanguage('select 1', 'text'), 'sql')
  assert.equal(codeLanguage('const count = 1', 'typescript'), 'typescript')
  assert.equal(codeLanguage('notes from a run'), 'text')
})
