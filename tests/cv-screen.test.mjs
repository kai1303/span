import assert from 'node:assert/strict'
import test from 'node:test'
import {
  requirements,
  screeningSchema,
  screeningSummary,
  screeningHighlights,
  localScreen,
  screenRequest,
  agentScreen,
  stale,
} from '../src/domains/hiring/screening.ts'
import { newPosition } from '../src/domains/hiring/model.ts'
const today = '2026-12-27'
const job = { ...newPosition(), updated: 34 }
const cv =
  'JavaScript, K8s, C++\nBuilt a database on PostgreSQL.\nDeployed workloads on Kubernetes.\nNo experience with Scala.'
test('local evidence uses literal tokens, aliases, project examples and surrounding context', () => {
  const terms = requirements('Java, C, C++, postgres, K8s, Scala, Java,\nPOSTGRES')
  const review = localScreen(cv, terms, job, today)
  assert.deepEqual(
    review.findings.map((f) => f.excerpt),
    [
      '',
      '',
      'JavaScript, K8s, C++',
      'Built a database on PostgreSQL.',
      'Deployed workloads on Kubernetes.',
      'No experience with Scala.',
    ],
  )
  assert.ok(screeningSchema.safeParse(review).success)
  assert.ok(!stale(review, job))
  assert.ok(stale(review, { ...job, updated: 35 }))
  assert.ok(stale(review, undefined))
  assert.throws(() => requirements(' , '))
  assert.throws(() => requirements(Array.from({ length: 21 }, (_, i) => i).join(',')))
  assert.throws(() => localScreen(' ', terms, job, today))
})
test('agent input contains only reviewed fields, with no silent truncation', () => {
  const q = screenRequest(cv, ['Java'], 'work with containers')
  assert.deepEqual(q.context, { requirements: ['Java'], description: 'work with containers', cv })
  assert.throws(() => screenRequest(cv.repeat(500), ['Java'], ''))
})
test('unverified evidence, extra fields, missing terms or duplicate indices cannot replace a review', () => {
  const { context } = screenRequest(cv, ['Kubernetes', 'Java'], '')
  const a = {
    index: 1,
    excerpt: 'Deployed workloads on Kubernetes.',
    question: 'How did you roll back failed deployments?',
  }
  const b = { index: 2, excerpt: '', question: 'Have you worked with Java?' }
  const parse = (value) => agentScreen(JSON.stringify(value), context, job, today, 'codex')
  const result = parse([b, a])
  assert.equal(result.findings[0].excerpt, a.excerpt)
  assert.ok(screeningSchema.safeParse(result).success)
  for (const invalid of [[a, a], [a], [a, { ...b, score: 50 }], [a, { ...b, excerpt: 'Invented' }], null]) {
    assert.throws(() => parse(invalid), /No findings/)
  }
  assert.equal(screeningSchema.safeParse({ ...result, raw: cv }).success, false)
})

import { mergeReview, rulesFor, screeningPlan } from '../src/domains/hiring/screening.ts'
import { sampleHiring } from '../src/domains/hiring/sample.ts'
import { hiringFlow } from '../src/domains/hiring/pipeline.ts'
import { move, newCandidate } from '../src/domains/hiring/model.ts'
test('AI cannot supply human review fields and changing evidence resets confirmation', () => {
  const { context } = screenRequest(cv, ['K8s'], '')
  const reviewer = { note: 'Check exact role', decision: 'Confirmed' }
  assert.throws(() =>
    agentScreen(
      JSON.stringify([{ index: 1, excerpt: '', question: 'What project?', reviewer }]),
      context,
      job,
      today,
      'codex',
    ),
  )
  const original = localScreen(cv, ['K8s'], job, today)
  original.findings[0].reviewer = reviewer
  const next = localScreen('K8s migrations', ['K8s'], job, today)
  assert.deepEqual(mergeReview(next, original).findings[0].reviewer, {
    note: reviewer.note,
    decision: 'Pending',
  })
  assert.deepEqual(mergeReview(original, original).findings[0].reviewer, reviewer)
})
test('retired automatic local checks fall back to manual with rules preserved', () => {
  const position = sampleHiring(today)[0]
  const original = rulesFor(position)
  assert.equal(original.method, 'manual')
  for (const method of ['local', 'manual', 'codex']) {
    const saved = { ...original, method }
    assert.ok(screeningPlan.safeParse(saved).success)
    const effective = rulesFor({ ...position, position: { ...position.position, screening: saved } })
    assert.deepEqual(effective, { ...original, method: method === 'local' ? 'manual' : method })
  }
})
test('position rules are bounded and case-insensitively unique', () => {
  const plan = rulesFor(sampleHiring(today)[0])
  assert.ok(screeningPlan.safeParse(plan).success)
  assert.ok(
    !screeningPlan.safeParse({ ...plan, rules: [...plan.rules, { ...plan.rules[0], label: 'Go ' }] }).success,
  )
})

test('continuous Sankey conserves flow, skips missing rounds and branches at the last stage', () => {
  const job = newPosition()
  const offer = move(newCandidate(today, job.id), 'Offer', today)
  delete offer.candidate.offers // Imported offers predate negotiation history.
  const declined = move(offer, 'Offer declined', today, 'Other offer')
  const screening = move(newCandidate(today, job.id), 'Screening', today)
  const rows = [declined, screening, move(newCandidate(today, job.id), 'Technical', today)]
  const layout = hiringFlow(rows, [job])
  assert.deepEqual(
    layout.main.map((g) => g.ids.length),
    [3, 0, 1, 1, 0, 0, 1, 0],
  )
  assert.deepEqual(layout.stops.find((s) => s.label === 'Offer · Declined').ids, [offer.id])
  for (const port of layout.main.slice(1, -1)) assert.equal(port.incoming, port.outgoing)
  assert.deepEqual(layout.stops.flatMap((s) => s.ids).sort(), rows.map((r) => r.id).sort())
})

test('summary separates EM decisions from missing CV evidence', () => {
  const report = localScreen('Built Go services', ['Go', 'SQL', 'Terraform'], job, today)
  assert.deepEqual(screeningSummary(report), {
    confirmed: [],
    missing: ['SQL', 'Terraform'],
    followUp: [],
    reviewed: 0,
    total: 3,
  })
  report.findings[0].reviewer = { decision: 'Confirmed', note: '' }
  report.findings[1].reviewer = { decision: 'Follow up', note: 'Ask about query tuning.' }
  assert.deepEqual(screeningSummary(report), {
    confirmed: ['Go'],
    missing: ['SQL', 'Terraform'],
    followUp: ['SQL'],
    reviewed: 2,
    total: 3,
  })
})

test('screening highlights keep mentions, missing evidence and EM judgments distinct', () => {
  const report = localScreen(cv, ['K8s', 'Scala', 'SQL'], job, today)
  assert.deepEqual(screeningHighlights(report), [
    { label: 'CV mentions', items: ['K8s', 'Scala'] },
    { label: 'Missing evidence', items: ['SQL'] },
  ])
  report.findings[0].reviewer = { decision: 'Confirmed', note: '' }
  report.findings[1].reviewer = { decision: 'Follow up', note: 'No experience with Scala.' }
  report.findings[2].reviewer = { decision: 'Follow up', note: 'Check SQL experience.' }
  assert.deepEqual(screeningHighlights(report), [
    { label: 'Key strengths', items: ['K8s'] },
    { label: 'Missing evidence', items: ['SQL'] },
    { label: 'Follow up', items: ['Scala'] },
  ])
  const changed = mergeReview(localScreen('Built with K8s', ['K8s'], job, today), report)
  assert.deepEqual(screeningHighlights(changed), [{ label: 'CV mentions', items: ['K8s'] }])
})
