import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, resolveProfile } from '../src/domains/factory/factoryProfiles.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'
import { period } from '../src/domains/factory/metrics.ts'
import { filterProfiles, profileComparison, rankProfiles } from '../src/domains/factory/profileMetrics.ts'
import { repairLabel } from '../src/domains/factory/model.ts'

test('Factory profile priority and explicit Custom respect worker and repair defaults', () => {
  const settings = {
    ...defaults,
    workspace: 'quality',
    repositories: { repo: 'balanced' },
    workers: { fast: 'remote' },
    customEffort: 'medium',
    customRepairs: 2,
  }
  assert.equal(resolveProfile(settings, 'other').name, 'quality')
  assert.equal(resolveProfile(settings, 'repo').source, 'repository')
  assert.deepEqual(resolveProfile(settings, 'repo', 'fast'), {
    name: 'fast',
    source: 'task',
    repairs: 1,
    effort: 'medium',
    worker: 'remote',
  })
  assert.equal(resolveProfile(settings, 'repo', 'custom').effort, 'medium')
  assert.equal(resolveProfile().effort, 'high')
  assert.equal(resolveProfile(undefined, '', 'fast').worker, 'local')
  assert.equal(
    repairLabel({ factoryProfile: resolveProfile(settings, 'repo'), repairs: [{}], stage: 'coding' }),
    'Automatic repair 1 of 2',
  )
})

test('profile metrics retain archived sessions, separate older runs, and exclude incomplete samples', () => {
  const base = {
    factoryProfile: resolveProfile(undefined, '', 'balanced'),
    stage: 'review',
    repairs: [],
    turns: [{ role: 'review', elapsedMs: 42, passed: true }],
    usage: [{ role: 'review', visit: 0, complete: true, tokens: 100 }],
  }
  const rows = [
    base,
    { ...base, repairs: ['verifying'], usage: [], turns: [{ role: 'review', elapsedMs: 80, passed: true }] },
    { ...base, stage: 'coding' },
    { ...base, factoryProfile: undefined },
    { ...base, factoryProfile: resolveProfile(), stage: 'failed', turns: [], usage: [] },
  ]
  assert.equal(filterProfiles(rows, 'all').length, 5)
  assert.equal(filterProfiles(rows, 'legacy').length, 1)
  const stats = profileComparison(rows)
  const group = stats.find((r) => r.name === 'balanced')
  assert.equal(group.sessions.length, 3)
  assert.equal(group.tokens, 100)
  assert.equal(group.tokenCount, 1)
  assert.equal(group.ms, 61)
  assert.equal(group.first.percent, 50)
  assert.equal(stats.find((r) => r.name === 'custom').tokens, null)
  assert.equal(stats.find((r) => r.name === 'legacy').sessions.length, 1)
})

import { sameTurn, stageModel, updateStage } from '../src/domains/factory/stageModels.ts'
test('Testing follows Coding until pinned, with model and effort scoped to one profile', () => {
  const initial = { ...defaults, workspace: 'balanced' }
  const saved = { delivery: { model: 'notes' }, review: { provider: 'codex', model: 'reviewer' } }
  let settings = updateStage(initial, 'balanced', 'coding', {
    model: 'new-model',
    effort: 'medium',
    instructions: 'private',
  })
  const current = (role, name = 'balanced') => stageModel(settings, name, role, saved)
  assert.equal(resolveProfile(settings).effort, 'medium')
  assert.equal(current('testing').model, 'new-model')
  assert.equal(current('testing', 'quality').model, 'gpt-6.3-astra')
  assert.equal(current('review').model, 'sonnet')
  assert.equal(current('review', 'custom').model, 'reviewer')
  assert.equal(current('delivery').model, 'notes')
  assert.equal(current('intake').model, 'gpt-5.6-luna')
  assert.ok(!JSON.stringify(settings).includes('private'))
  assert.ok(sameTurn(current('coding'), current('testing')))
  settings = updateStage(settings, 'balanced', 'testing', { model: 'new-model', effort: 'low' })
  assert.ok(!sameTurn(current('coding'), current('testing')))
  settings = updateStage(settings, 'balanced', 'coding', { model: 'other', effort: 'low' })
  assert.ok(!sameTurn(current('coding'), current('testing')))
  settings = updateStage(settings, 'balanced', 'testing')
  assert.equal(current('testing').model, 'other')
  assert.ok(sameTurn(current('coding'), current('testing')))
  assert.equal(initial.models, undefined)
})

test('90-day examples distribute first passes and both repair paths across all profiles', () => {
  const now = Date.UTC(2026, 11, 31, 12)
  const rows = period(exampleMetrics(now, []), now, 90, 'all')
  const groups = profileComparison(rows)
  assert.equal(groups.length, 4)
  for (const group of groups) {
    assert.ok(group.first.passed > 0 && group.first.passed < group.first.total)
    assert.deepEqual(new Set(group.sessions.flatMap((r) => r.repairs)), new Set(['checking', 'verifying']))
  }
  for (const measure of ['Work time', 'Tokens', 'First pass']) {
    const { ranked, max } = rankProfiles([...rows, { stage: 'coding' }], measure)
    assert.equal(ranked.at(-1).value, null)
    assert.equal(ranked.at(-1).name, 'legacy')
    const values = ranked.slice(0, -1).map((g) => g.value)
    const success = measure === 'First pass'
    assert.deepEqual(
      values,
      [...values].sort((a, b) => (success ? b - a : a - b)),
    )
    assert.equal(max, success ? 100 : Math.max(...values))
  }
})
