import { offerSummary, validOffers } from '../src/domains/hiring/offers.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  active,
  ratingsSchema,
  interviewPlan,
  current,
  move,
  matchSkills,
  newCandidate,
  newPosition,
  validateHiring,
} from '../src/domains/hiring/model.ts'
import { lanes, boardTarget, moveOptions, nextStage, roundHint } from '../src/domains/hiring/board.ts'
import { compareRatings, interviewSummary, roundSession } from '../src/domains/hiring/interviewReview.ts'
import { candidateTimeline, capacity, flow, insights, schedule } from '../src/domains/hiring/queries.ts'
import { candidateSteps } from '../src/domains/hiring/candidateSteps.ts'
import { fillProfile, intakeRequest, readProfile } from '../src/domains/hiring/intake.ts'
import { reportable } from '../src/domains/insights/privacy.ts'
import { readRoute, routeFor, pages } from '../src/shell/navigation.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { confirmedSnapshot } from '../src/domains/workspace/confirmedSnapshot.ts'
import { sampleHiring } from '../src/domains/hiring/sample.ts'
import { record } from '../server/input.ts'

const day = '2026-03-07'
const job = newPosition()
const row = newCandidate(day, job.id)
function sentOffer(row, date) {
  const offer = move(row, 'Offer', date)
  const visit = offer.candidate.trail.length - 1
  offer.candidate.offers = [
    {
      kind: 'Draft',
      visit,
      day: date,
      compensation: 'USD 120,000 per year',
      start: '2026-04-01',
      deadline: '2026-03-20',
    },
    { kind: 'Sent', visit, day: date },
  ]
  return offer
}
const offer = sentOffer(row, '2026-03-09')
const hire = move(offer, 'Hired', '2026-03-11')
test('agent intake verifies CV details, preserves manual fields and cannot change hiring decisions', () => {
  const cv = 'Jo Lee\njo@example.org\nSQL, Go\nhttps://github.com/jo\nhttps://github.com.evil.example/jo'
  const details = {
    name: 'Jo Lee',
    email: 'jo@example.org',
    linkedin: '',
    github: 'https://github.com/jo',
    skills: ['SQL', 'Go'],
  }
  assert.deepEqual(intakeRequest(cv).context, { cv })
  assert.throws(() => intakeRequest('  '))
  assert.throws(() => intakeRequest('x'.repeat(12000)))
  const person = newCandidate(day, job.id)
  person.title = 'Jo'
  person.candidate.email = 'contact@example.org'
  const filled = fillProfile(person, readProfile(JSON.stringify(details), cv))
  assert.equal(filled.title, person.title)
  assert.deepEqual(filled.candidate, { ...person.candidate, skills: 'SQL, Go', github: details.github })
  for (const patch of [
    { email: 'other@example.org' },
    { skills: ['Python'] },
    { stage: 'Offer' },
    { github: 'https://github.com.evil.example/jo' },
  ]) {
    assert.throws(() => readProfile(JSON.stringify({ ...details, ...patch }), cv), /No fields were changed/)
  }
})
test('manager links resolve to private hiring records and stay out of reporting', () => {
  for (const r of [row, job]) {
    const hash = '#/' + routeFor(r, pages[0])
    const { page, id } = readRoute(hash)
    assert.equal(page.key, 'hiring')
    assert.equal(page.kind, r.kind)
    assert.equal(id, r.id)
    assert.equal(contributorRoute(hash).page.key, 'home')
  }
  assert.deepEqual(reportable([row, job, { kind: 'issue', id: 'related', sourceId: row.id }]), [])
})
test('check source links, explicit scorecards, and case-insensitive skill overlap', () => {
  for (const r of sampleHiring(day)) {
    validateHiring(r)
    assert.ok(record.safeParse(r).success)
  }
  for (const github of ['bad', 'javascript:bad', 'https://user:s@example.org']) {
    assert.throws(() => validateHiring({ ...row, candidate: { ...row.candidate, github } }), /HTTPS/)
  }
  assert.deepEqual(matchSkills(' SQL, Go, SQL', 'SQL, go, Go, Rust'), {
    total: 3,
    matched: ['sql', 'go'],
    missing: ['rust'],
  })
  const r = sampleHiring(day).find((r) => r.candidate?.interviews[0]?.review)
  r.candidate.interviews[0].review.score = 0
  assert.throws(() => validateHiring(r))
})
test('decisions require an offer or a reason and close the follow-up', () => {
  assert.throws(() => move(row, 'Hired', day))
  assert.throws(() => move(offer, 'Rejected', day, 'other'))
  assert.throws(() => move(offer, 'Offer declined', '2026-03-12', ' '))
  assert.throws(() => move(hire, 'Offer', '2026-03-12'))
  const rejected = move(
    { ...row, candidate: { ...row.candidate, next: 'Call', followUp: day } },
    'Rejected',
    day,
    'Missing experience',
  )
  assert.equal(rejected.candidate.followUp, '')
  assert.equal(current(row).stage, 'Sourced')
  assert.equal(active(hire), false)
  assert.deepEqual(capacity(job, [hire, rejected, offer]), {
    remaining: 0,
    active: 1,
    hired: 1,
    available: false,
  })
  assert.equal(
    confirmedSnapshot(
      { revision: 1, data: { items: [offer] } },
      hire,
      { ...hire, updated: 3, candidate: { ...hire.candidate, memberId: 'hire' } },
      '"2"',
    ),
    undefined,
  )
})
test('Sankey and funnel reflect the last stage, skipped rounds, repeated visits and resolved offers', () => {
  const pool = Array.from({ length: 3 }, () => newCandidate(day, job.id))
  const declined = move(sentOffer(pool[0], day), 'Offer declined', day, 'Timing')
  const repeated = move(move(move(pool[1], 'Screening', day), 'Technical', day), 'Screening', day)
  const rows = [hire, declined, repeated, move(pool[2], 'Offer', day)]
  const stats = insights(rows, [])
  assert.equal(stats.time, 4)
  assert.equal(stats.acceptance, 50)
  assert.deepEqual(
    stats.funnel.find((s) => s.stage === 'Offer'),
    { stage: 'Offer', reached: 3, here: 1, exits: 1 },
  )
  assert.equal(stats.funnel.find((s) => s.stage === 'Screening').reached, 1)
  assert.deepEqual(stats.sources, [{ source: 'CV', count: 4, hires: 1 }])
  const layout = flow(rows)
  assert.equal(layout.stages[1].find((b) => b.label === 'Offer').ids.length, 3)
  assert.deepEqual(layout.stages[2].find((b) => b.label === 'Hired').ids, [hire.id])
})
test('interview feedback becomes due at the scheduled end, canceled and future time excluded', () => {
  const now = new Date(day + 'T12:00')
  const r = newCandidate(day)
  const session = { day, time: '11:00', minutes: 60, round: 'Technical', interviewer: 'Lee', canceled: false }
  r.candidate.interviews = [
    session,
    {
      ...session,
      time: '10:00',
      review: { at: now.getTime(), score: 4, recommendation: 'Yes', feedback: 'Clear.' },
    },
    { ...session, time: '09:00', canceled: true },
    { ...session, time: '14:00' },
  ]
  const sessions = schedule([r], now)
  assert.deepEqual(
    sessions.map((s) => s.status),
    ['Canceled', 'Reviewed', 'Feedback due', 'Upcoming'],
  )
  assert.equal(roundSession(sessions).status, 'Feedback due')
  assert.equal(roundSession(sessions.filter((s) => s.status !== 'Feedback due')).status, 'Upcoming')
  const stats = insights([r], sessions)
  assert.equal(stats.hours, 2)
  assert.equal(stats.feedback, 1)
  assert.deepEqual(stats.workload, [['Lee', 120]])
  assert.equal(stats.acceptance, null)
})

test('board separates current stages and follows the selected position’s interview order', () => {
  const rows = sampleHiring(day).filter((r) => r.kind === 'candidate')
  const live = lanes('Active', rows)
  const closed = lanes('Closed', rows)
  assert.deepEqual(
    [...live, ...closed].flatMap((c) => c.rows.map((r) => r.id)).sort(),
    rows.map((r) => r.id).sort(),
  )
  const rounds = interviewPlan(job).reverse()
  const position = { ...job, position: { ...job.position, rounds } }
  const byRound = lanes('By round', rows, position)
  assert.deepEqual(
    byRound.map((c) => c.label),
    rounds.map((r) => r.round),
  )
  assert.deepEqual(
    byRound.flatMap((c) => c.rows.map((r) => r.id)).sort(),
    live
      .find((c) => c.label === 'Interviews')
      .rows.map((r) => r.id)
      .sort(),
  )
  assert.equal(boardTarget('Interviews', position), 'Behavioral')
  assert.equal(nextStage(row, position), 'CV screening')
  assert.equal(nextStage(move(row, 'CV screening', day), position), 'Behavioral')
  assert.equal(nextStage(offer, position), undefined)
  assert.ok(!moveOptions(row, position).includes('Hired'))
  assert.ok(!moveOptions(row, position).includes('Offer declined'))
  assert.ok(moveOptions(offer, position).includes('Hired'))
  assert.ok(moveOptions(offer, position).includes('Offer declined'))
  assert.throws(() => boardTarget('Offer'), /position/)
  assert.equal(readRoute('#/hiring?view=pipeline').page.hiringView, 'pipeline')
})

test('skipped interview rounds stay visible for existing candidates and are excluded from future moves', () => {
  const rounds = interviewPlan(job).map((v, i) => ({ ...v, disabled: i === 0 }))
  const role = { ...job, position: { ...job.position, rounds } }
  validateHiring(role)
  assert.equal(roundHint([job, role]), '3–4 rounds per position')
  assert.equal(boardTarget('Interviews', role), 'Technical')
  assert.throws(() => boardTarget('Screening', role), /skipped/)
  assert.ok(!moveOptions(row, role).includes('Screening'))
  const existing = move(row, 'Screening', day)
  assert.equal(nextStage(existing, role), 'Technical')
  assert.equal(nextStage(move(row, 'CV screening', day), role), 'Technical')
  assert.equal(lanes('By round', [], role).length, 3)
  assert.deepEqual(lanes('By round', [existing], role)[0].rows, [existing])
  assert.throws(() =>
    validateHiring({
      ...role,
      position: { ...role.position, rounds: rounds.map((r) => ({ ...r, disabled: true })) },
    }),
  )
})

test('interview progress counts rounds once and separates conflicting panel recommendations', () => {
  const now = new Date(day + 'T17:00')
  const r = move(newCandidate(day), 'Technical', day)
  const settings = interviewPlan(job)
  settings[0].disabled = true
  const position = { ...job, position: { ...job.position, rounds: settings } }
  const session = { day, time: '10:00', minutes: 45, round: 'Technical', interviewer: 'A', canceled: false }
  const review = {
    at: now.getTime(),
    score: 4,
    recommendation: 'Strong yes',
    feedback: 'Clear',
    strengths: 'Used examples',
  }
  r.candidate.interviews = [
    { ...session, review },
    { ...session, canceled: true },
    {
      ...session,
      interviewer: 'B',
      time: '11:00',
      review: { ...review, score: 2, recommendation: 'No', concerns: 'Missed timeouts' },
    },
  ]
  const result = interviewSummary(r, position, now)
  assert.deepEqual([result.completed, result.total, result.cards, result.yes, result.no], [1, 3, 2, 1, 1])
  assert.equal(result.groups[0].featured.interview.interviewer, 'B')
  r.candidate.interviews.push({ ...session, interviewer: 'C' })
  const waiting = interviewSummary(r, position, now)
  assert.equal(waiting.due, 1)
  assert.equal(waiting.completed, 0)
  assert.equal(waiting.groups[0].featured.interview.interviewer, 'C')
  r.candidate.interviews[3].review = { ...review, feedback: ' ' }
  const draft = interviewSummary(r, position, now)
  assert.equal(draft.completed, 0)
  assert.equal(draft.cards, 2)
})

test('scorecards compare shared criteria without assigning scores to missing feedback', () => {
  const testing = { criterion: 'Testing', score: 5, note: 'Retries' }
  const asyncRating = { criterion: 'Async', score: 4, note: 'Slow connections' }
  const { rows, disputed } = compareRatings([
    { ratings: [testing, asyncRating] },
    { ratings: [{ ...asyncRating, criterion: ' async ', score: 1 }] },
    {},
  ])
  assert.equal(disputed, 'async')
  assert.deepEqual(
    rows.map((row) => row.ratings.map((r) => r?.score)),
    [
      [5, undefined, undefined],
      [4, 1, undefined],
    ],
  )
  assert.equal(compareRatings([{}, {}]).rows.length, 0)
  for (const invalid of [
    [testing, { ...testing, criterion: ' TESTING ' }],
    [{ ...testing, score: 0 }],
    [{ ...testing, score: 6 }],
    [{ ...testing, criterion: '  ' }],
  ])
    assert.equal(ratingsSchema.safeParse(invalid).success, false)
})

test('timeline orders dated notes and stage changes without changing stage durations or stored note order', () => {
  const reviewed = move(move(newCandidate(day), 'Screening', '2026-03-09'), 'Technical', '2026-03-09')
  const closed = move(reviewed, 'Rejected', '2026-03-12', 'Role closed')
  const notes = [
    { day: '2026-03-08', note: 'Called' },
    { day: '2026-03-09', note: 'Sent details' },
    { day: '2026-03-09', note: 'Asked for CV' },
  ]
  closed.candidate.outreach = notes
  const events = candidateTimeline(closed, '2026-03-15')
  assert.deepEqual(
    events.map((e) => (e.kind === 'contact' ? e.note : e.stage)),
    ['Rejected', 'Sent details', 'Asked for CV', 'Technical', 'Screening', 'Called', 'Sourced'],
  )
  assert.equal(events[0].reason, 'Role closed')
  assert.deepEqual(
    events.filter((e) => e.kind === 'stage').map((e) => e.duration),
    [undefined, 3, 0, 2],
  )
  assert.deepEqual(
    events.filter((e) => e.kind === 'contact').map((e) => e.index),
    [1, 2, 0],
  )
  assert.equal(notes[0].note, 'Called')
  assert.equal(candidateTimeline(reviewed, '2026-03-10')[0].duration, 1)
})

test('the journey follows the configured plan, groups repeat visits and attaches notes by date', () => {
  const position = newPosition()
  position.position.rounds = interviewPlan(position)
  position.position.rounds[3].disabled = true
  const first = move(newCandidate('2026-03-01', position.id), 'Technical', '2026-03-02')
  const back = move(move(first, 'Screening', '2026-03-03'), 'Technical', '2026-03-04')
  back.candidate.outreach.push({ day: '2026-03-06', note: 'Replied' })
  const now = new Date(day + 'T15:00')
  back.candidate.outreach.push({ day: '2026-03-03', note: 'Follow up' })
  const { steps } = candidateSteps(back, position, day, now)
  assert.deepEqual(
    steps.map((s) => s.stage),
    ['Sourced', 'CV screening', 'Screening', 'Technical', 'System design', 'Offer'],
  )
  assert.equal(steps[1].skipped, true)
  assert.deepEqual(
    steps[2].notes.map((n) => n.note),
    ['Follow up'],
  )
  assert.deepEqual(
    steps[3].notes.map((n) => n.note),
    ['Replied'],
  )
  assert.deepEqual(
    steps[3].visits.map((v) => v.day),
    ['2026-03-04', '2026-03-02'],
  )
  assert.deepEqual(
    steps.filter((s) => s.planned).map((s) => s.stage),
    ['System design', 'Offer'],
  )
  const closed = move(back, 'Rejected', day, 'Role closed')
  const result = candidateSteps(closed, position, day, now)
  assert.deepEqual(
    result.steps.map((s) => s.stage),
    ['Sourced', 'Screening', 'Technical', 'Rejected'],
  )
  assert.equal(result.steps.at(-1).visits[0].reason, 'Role closed')
  assert.equal(
    result.steps.some((s) => s.planned),
    false,
  )
})

test('reordered rounds retain disabled history and contacts use the last stage on shared dates', () => {
  const position = newPosition()
  const [screen, tech, design, behavior] = interviewPlan(position)
  position.position.rounds = [tech, { ...screen, disabled: true }, behavior, design]
  const row = move(move(newCandidate(day, position.id), 'Screening', day), 'Technical', day)
  row.candidate.outreach.push({ day, note: 'Completed call' })
  const { steps } = candidateSteps(row, position, day, new Date(day + 'T15:00'))
  assert.deepEqual(
    steps.map((s) => s.stage),
    ['Sourced', 'CV screening', 'Technical', 'Screening', 'Behavioral', 'System design', 'Offer'],
  )
  assert.equal(steps[2].notes[0].note, 'Completed call')
  assert.equal(steps[3].planned, false)
})

test('a past CV stage only gets a check when every finding has a current review', () => {
  const demo = sampleHiring(day)
  const row = demo.find((r) => r.id === 'applicant-riley')
  const position = demo.find((r) => r.id === row.candidate.positionId)
  const now = new Date(day + 'T15:00')
  const checked = () =>
    candidateSteps(row, position, day, now).steps.find((s) => s.stage === 'CV screening').complete
  const findings = row.candidate.screening.findings
  assert.equal(checked(), false)
  findings[0].reviewer = { decision: 'Confirmed', note: '' }
  assert.equal(checked(), false)
  findings[1].reviewer = { decision: 'Follow up', note: 'Ask in interview' }
  assert.equal(checked(), true)
  position.updated++
  assert.equal(checked(), false)
  delete row.candidate.screening
  assert.equal(checked(), false)
})

test('the timeline includes saved reviews and upcoming interviews without corresponding board moves', () => {
  const demo = sampleHiring(day)
  const alex = demo.find((r) => r.id === 'applicant-alex')
  const position = demo.find((r) => r.id === alex.candidate.positionId)
  alex.candidate.trail = alex.candidate.trail.filter((t) => t.stage !== 'CV screening')
  alex.candidate.interviews.push({
    round: 'Behavioral',
    day,
    time: '17:00',
    minutes: 45,
    interviewer: 'Leo',
    canceled: false,
  })
  const before = structuredClone(alex)
  const { steps } = candidateSteps(alex, position, day, new Date(day + 'T15:00'))
  assert.deepEqual(
    steps.filter((s) => s.stage === 'CV screening').map((s) => s.day),
    [alex.candidate.screening.day],
  )
  const upcoming = steps.find((s) => s.stage === 'Behavioral')
  assert.equal(upcoming.planned, true)
  assert.equal(upcoming.group.featured.index, alex.candidate.interviews.length - 1)
  assert.deepEqual(alex, before)
})

test('offer decisions apply only to the latest sent terms and visit', () => {
  const c = offer.candidate
  assert.equal(offerSummary(c).status, 'Sent')
  assert.equal(offerSummary(hire.candidate).status, 'Accepted')
  assert.equal(
    offerSummary(move(offer, 'Offer declined', '2026-03-10', 'Timing').candidate).status,
    'Declined',
  )
  const [draft, sent] = c.offers
  const response = { day: '2026-03-10', visit: 1, kind: 'Response', note: 'Later start' }
  const revised = { ...draft, day: response.day, start: '2026-05-01' }
  const pending = { ...offer, candidate: { ...c, offers: [draft, sent, response, revised] } }
  assert.equal(offerSummary(pending.candidate).status, 'Draft')
  assert.equal(validOffers(pending.candidate), true)
  assert.ok(!moveOptions(pending, job).includes('Hired'))
  assert.throws(() => move(pending, 'Hired', response.day), /sent/)
  assert.throws(() => move(pending, 'Screening', draft.day), /offer update/)
  for (const offers of [
    [draft, response],
    [sent],
    [draft, sent, sent],
    [{ ...draft, deadline: '2026-08-10' }],
    [draft, sent, response, sent],
  ]) {
    assert.equal(validOffers({ ...c, offers }), false)
  }
  const returned = move(move(offer, 'Technical', draft.day), 'Offer', draft.day)
  assert.equal(offerSummary(returned.candidate).terms, undefined)
  assert.throws(() => move(returned, 'Offer declined', draft.day, 'Timing'), /sent/)
  assert.equal(offerSummary({ ...c, offers: undefined }).canDecide, true)
})
