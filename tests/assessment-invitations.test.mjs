import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assessmentError } from '../src/domains/people/growth/skills/assessment.ts'
import {
  compareSubmission,
  invitationEmail,
  requestPeriods,
} from '../src/domains/people/growth/skills/invitations.ts'

const invite = { quarter: '2026-Q4', id: 'a'.repeat(32), submitted: true }
const review = {
  quarter: invite.quarter,
  target: 4,
  ratings: { impact: { manager: 3, note: 'Manager example', record: 'doc' } },
}
const response = {
  quarter: invite.quarter,
  answers: { impact: { self: 4, note: 'Engineer example' }, design: { self: 2, note: 'Design example' } },
}

test('separate evidence survives comparison and unscored skills remain empty', () => {
  const combined = compareSubmission(review, invite, response)
  assert.deepEqual(combined.ratings.impact, {
    ...review.ratings.impact,
    self: 4,
    selfNote: 'Engineer example',
  })
  assert.deepEqual(combined.ratings.design, { note: '', self: 2, selfNote: 'Design example' })
  assert.equal(assessmentError(combined), '')
  assert.equal(review.ratings.impact.self, undefined)
  assert.equal(combined.ratings.design.manager, undefined)
  assert.throws(() => compareSubmission(combined, invite, response))
  assert.throws(() => compareSubmission({ ...review, ratings: {} }, invite, response))
  assert.throws(() => compareSubmission(review, invite, { ...response, quarter: '2026-Q3' }))
  assert.equal(requestPeriods([review], [], '2026-12-01')[0], '2026-Q4')
  assert.equal(requestPeriods([combined], [], '2026-12-01')[0], '2026-Q3')
  assert.equal(requestPeriods([], [invite], '2026-12-01')[0], '2026-Q3')
})
test('invitation mail only includes the quarter and hosted link', () => {
  const link = { ...invite, link: 'https://assess.example.org/#' + 'a'.repeat(64), local: false }
  const mail = invitationEmail('engineer+team@example.org', link)
  const url = new URL(mail.href)
  assert.equal(url.searchParams.get('subject'), 'Span self-assessment · 2026-Q4')
  assert.equal(url.searchParams.get('body').replaceAll('\r', ''), mail.preview.description)
  assert(mail.preview.description.includes(link.link))
  assert.equal(invitationEmail('email@example.org\nBcc:bad@example.org', link), undefined)
  assert.equal(invitationEmail('email@example.org', { ...link, local: true }), undefined)
})
