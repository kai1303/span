import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { growthDirectory, growthPath, evidenceFor } from '../src/domains/people/growth/queries.ts'
import {
  sections,
  careerFields,
  reviewFields,
  documentBody,
  evidenceLine,
} from '../src/domains/people/growth/notes.ts'
import { goalState, milestones } from '../src/domains/people/growth/goals.ts'
import { meetingBody, readAgenda } from '../src/domains/people/meetingNotes.ts'

const row = (kind, id, fields = {}) => ({ ...draftItem(kind), title: id, id, status: 'Planned', ...fields })
const people = [row('person', 'Leo'), row('person', 'Maya'), row('stakeholder', 'Ari')]
const note = (id, category, extra = {}) => row('growth', id, { people: ['Maya'], category, ...extra })

test('growth links keep the member and tab on reload without changing other routes', () => {
  const { page, id } = readRoute('#/' + growthPath('member_2', 'Reviews'))
  assert.equal(id, 'member_2')
  assert.equal(page.memberTab, 'reviews')
  assert.equal(page.key, 'team')
  assert.equal(readRoute('#/growth/note-1').id, 'note-1')
  assert.equal(readRoute('#/projects?person=Maya').page.memberTab, undefined)
  assert.equal(growthDirectory(people, 'Leo', 'unknown').tab, 'Overview')
  assert.equal(growthDirectory(people, 'missing').person, undefined)
})

test('each person sees their goals, notes and reviews, including old records without a category', () => {
  const items = [
    ...people,
    note('old goal', undefined, { target: '2027-01-01' }),
    note('plain'),
    note('recognition', 'Recognition', { start: '2026-01-02' }),
    note('other', 'Feedback', { people: ['Leo'] }),
    note('review', 'Performance review'),
    note('finished', 'Growth goal', { status: 'Completed' }),
  ]
  const page = growthDirectory(items)
  assert.equal(page.person.id, 'Maya')
  assert.equal(page.counts.get('Maya'), 1)
  assert.deepEqual(
    page.team.map((p) => p.id),
    ['Leo', 'Maya'],
  )
  assert.deepEqual(
    page.goals.map((g) => g.title),
    ['old goal'],
  )
  assert.deepEqual(
    page.pastGoals.map((g) => g.title),
    ['finished'],
  )
  assert.deepEqual(
    page.feedback.map((g) => g.title),
    ['recognition', 'plain'],
  )
  assert.deepEqual(
    page.reviews.map((g) => g.title),
    ['review'],
  )
  assert.deepEqual(
    growthDirectory(items, 'Leo', 'feedback').feedback.map((g) => g.title),
    ['other'],
  )
})

test('the nearest active review is shown before later cycles and completed reviews stay in history', () => {
  const page = growthDirectory(
    [
      ...people,
      note('later', 'Performance review', { target: '2027-06-01' }),
      note('sooner', 'Performance review', { target: '2027-02-01' }),
      note('last', 'Performance review', { status: 'Completed' }),
    ],
    'Maya',
    'reviews',
  )
  assert.equal(page.tab, 'Reviews')
  assert.equal(page.reviews[0].title, 'sooner')
  assert.equal(page.pastReviews[0].title, 'last')
})

test('evidence excludes unrelated records, private reviews, canceled work and other assignees', () => {
  const review = note('review', 'Performance review')
  const meeting = row('meeting', 'sync', {
    category: '1:1',
    people: ['Maya'],
    start: '2027-02-01',
    time: '10:30',
  })
  const items = [
    ...people,
    review,
    note('other', 'Performance review'),
    note('praise', 'Positive feedback'),
    meeting,
    row('issue', 'team task', { owner: 'Leo', people: ['Maya'] }),
    row('issue', 'canceled', { owner: 'Maya', status: 'Canceled' }),
    row('project', 'project', { owner: 'Maya' }),
    row('commitment', 'followup', { people: ['Maya'] }),
  ]
  assert.deepEqual(
    evidenceFor(items, review).map((r) => r.id),
    ['praise', 'sync', 'project', 'followup'],
  )
  assert.match(evidenceLine(meeting), /2027-02-01 · 10:30/)
  assert.equal(evidenceFor(items, { ...review, people: [] }).length, 0)
})

test('career and review sections preserve unstructured text and multiline answers', () => {
  for (const headings of [careerFields, reviewFields]) {
    const notes = 'Original record\n\n## Context\nMore notes'
    const fields = Object.fromEntries(headings.map((h) => [h, 'First line\nSecond line']))
    assert.equal(sections(notes, headings).notes, notes)
    assert.equal(documentBody(notes, {}, headings), notes)
    assert.deepEqual(sections(documentBody(notes, fields, headings), headings), { notes, fields })
  }
})

test('reordering milestones keeps completed work and notes, with percentage taken from checked milestones', () => {
  const topics = milestones('Walkthrough\nChecklist\nNew item', [{ title: 'Checklist', done: true }])
  const body = meetingBody(topics, 'Existing notes', 'Milestones')
  const state = goalState(note('goal', 'Growth goal', { body, value: 20 }))
  assert.equal(state.percent, 33)
  assert.equal(state.done, 1)
  assert.equal(state.topics[1].done, true)
  assert.equal(state.notes, 'Existing notes')
  assert.equal(readAgenda(body).topics.length, 0)
  assert.equal(goalState(note('manual', 'Growth goal', { value: 20 })).percent, 20)
})
