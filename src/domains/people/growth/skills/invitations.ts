import { mailbox } from '../../../workspace/gmail.ts'
import { availablePeriods, type Review } from './assessment.ts'
import { skills, type SkillId } from './rubric.ts'

export type Invitation = { id: string; quarter: string; submitted: boolean; expires: number }
export type Link = Invitation & { link: string; local: boolean }
export type ResponseData = {
  quarter: string
  answers: Partial<Record<SkillId, { self: number; note: string }>>
}

export function requestPeriods(history: Review[], requests: Invitation[], today: string) {
  return availablePeriods([], today).filter(
    (quarter) =>
      !requests.some((row) => row.quarter === quarter) &&
      !history.some(
        (r) => r.quarter === quarter && (r.submission || Object.values(r.ratings).some((s) => s.self)),
      ),
  )
}

export function compareSubmission(review: Review, request: Invitation, data: ResponseData): Review {
  if (
    !request.submitted ||
    review.quarter !== request.quarter ||
    data.quarter !== request.quarter ||
    !Object.values(review.ratings).some((row) => row.manager)
  )
    throw Error('Save your manager ratings first.')
  if (review.submission || Object.values(review.ratings).some((row) => row.self))
    throw Error('This quarter already has self-ratings.')
  const ratings = { ...review.ratings }
  for (const { id } of skills) {
    const answer = data.answers[id]
    if (answer) ratings[id] = { note: '', ...ratings[id], self: answer.self, selfNote: answer.note }
  }
  return { ...review, submission: request.id, ratings }
}

export function invitationEmail(to: string, link: Link) {
  if (link.local || !mailbox(to)) return
  const title = 'Span self-assessment · ' + link.quarter
  const description = [
    'Please complete your skills assessment in Span.',
    link.link,
    'No sign-in is required. Please keep this one-time link private.',
  ].join('\n\n')
  const href =
    'mailto:' +
    to +
    '?subject=' +
    encodeURIComponent(title) +
    '&body=' +
    encodeURIComponent(description.replaceAll('\n', '\r\n'))
  return { href, preview: { title, description, start: null, end: null } }
}
