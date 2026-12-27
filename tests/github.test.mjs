import assert from 'node:assert/strict'
import test from 'node:test'
import {
  repositoryName,
  repositoryChoices,
  summarize,
  median,
  defaults,
} from '../src/domains/workspace/github.ts'

test('GitHub setup requires an explicit choice and accepts github.com repository URLs', () => {
  assert.deepEqual(defaults.repos, [])
  assert.equal(repositoryName(' https://github.com/cli/cli.git/ '), 'cli/cli')
  assert.equal(repositoryName('Octo-Cat/.github'), 'Octo-Cat/.github')
  for (const name of [
    'https://other.example/team/repo',
    'org/-/x',
    'foo/..',
    '-foo/x',
    'foo-/x',
    'foo/bar?key',
    'https://github.com@other.example/foo/bar',
    'foo/bar;date',
  ]) {
    assert.equal(repositoryName(name), '')
  }
})
test('Repository search matches recently pushed repositories and accepts unlisted names once', () => {
  const recent = ['Org/App', 'org/Docs', 'demo/api']
  assert.deepEqual(repositoryChoices(recent, ['ORG/app'], 'org'), ['org/Docs'])
  assert.deepEqual(repositoryChoices(recent, [], 'org/app'), ['Org/App'])
  assert.deepEqual(repositoryChoices(recent, [], 'https://github.com/example/tools'), ['example/tools'])
  assert.deepEqual(repositoryChoices(recent, ['Example/tools'], 'example/tools'), [])
})
test('Pull request summaries use a pooled median and keep older review requests first', () => {
  const rows = [
    {
      repo: 'one/ui',
      open: 30,
      waiting: [{ number: 2, created: 30 }],
      firstReview: [1800, 3600],
      mergeTime: [86400],
    },
    {
      repo: 'two/api',
      open: 2,
      waiting: [{ number: 2, created: 10 }],
      firstReview: [600],
      mergeTime: [172800],
    },
  ]
  const summary = summarize(rows)
  assert.deepEqual(
    summary.waiting.map((pr) => pr.repo),
    ['two/api', 'one/ui'],
  )
  assert.equal(summary.open, 32)
  assert.equal(summary.first, '30m')
  assert.equal(summary.merge, '1.5d')
  assert.equal(summary.reviewed, 3)
  assert.equal(median([0]), 0)
  assert.equal(summarize([]).first, '—')
  assert.equal(summarize([]).merge, '—')
})
