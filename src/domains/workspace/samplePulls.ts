import type { PersonalPull, Sample, EngineeringActivity } from './github.ts'
import type { RepoPull } from '../insights/flowTypes.ts'

export function samplePulls(now: number): Sample[] {
  const ago = (hours: number) => Math.floor(now / 1000) - hours * 3600
  const base: PersonalPull = {
    number: 482,
    title: 'Trace slow search queries',
    author: 'you',
    mine: true,
    draft: false,
    updated: ago(1),
    requestedAt: null,
    requests: 0,
    decision: 'CHANGES_REQUESTED',
    checks: 'FAILURE',
    merge: 'BLOCKED',
  }
  const pulls: PersonalPull[] = [
    base,
    {
      ...base,
      number: 478,
      title: 'Cache index metadata',
      updated: ago(5),
      requests: 1,
      decision: 'REVIEW_REQUIRED',
      checks: 'SUCCESS',
    },
    {
      ...base,
      number: 476,
      title: 'Record query durations',
      updated: ago(9),
      decision: 'APPROVED',
      merge: 'CLEAN',
      checks: 'SUCCESS',
    },
    {
      ...base,
      number: 203,
      title: 'Tune query ranking',
      author: 'maya',
      mine: false,
      updated: ago(3),
      requestedAt: ago(5),
      requests: 1,
      decision: 'REVIEW_REQUIRED',
      checks: 'SUCCESS',
    },
    {
      ...base,
      number: 481,
      title: 'Handle empty result sets',
      author: 'leo',
      mine: false,
      updated: ago(2),
      requestedAt: ago(27),
      requests: 1,
      decision: 'REVIEW_REQUIRED',
      checks: 'PENDING',
    },
  ]
  return [
    {
      repo: 'span-example/search',
      open: pulls.length,
      merged: 0,
      waiting: [],
      firstReview: [],
      mergeTime: [],
      personal: { pulls, partial: false },
    },
  ]
}

export function contributorFlow(now: number): RepoPull[] {
  const merged = Math.floor(now / 1000) - 17 * 3600
  return [
    {
      repo: 'span-example/search',
      number: 470,
      title: 'Instrument query latency',
      draft: false,
      waiting: false,
      partial: false,
      created: merged - 54000,
      requested: merged - 38000,
      first: merged - 2700,
      approved: merged - 1200,
      merged,
      sha: 'bc21ada'.padEnd(40, '0'),
      changes: 0,
      pending: null,
    },
    ...samplePulls(now).flatMap((s) =>
      s.personal!.pulls.map((pr) => ({
        repo: s.repo,
        number: pr.number,
        title: pr.title,
        created: pr.updated - 48 * 3600,
        merged: null,
        sha: null,
        draft: pr.draft,
        waiting: !!pr.requests,
        pending: pr.requestedAt,
        requested: null,
        first: pr.requests ? null : pr.updated,
        approved: pr.decision === 'APPROVED' ? pr.updated : null,
        changes: pr.decision === 'CHANGES_REQUESTED' ? 1 : 0,
        partial: false,
      })),
    ),
  ]
}

export function sampleEngineering(now: number): EngineeringActivity[] {
  return contributorFlow(now).map((p) => {
    const state = p.number === 482 ? 'FAILURE' : p.number === 481 ? 'PENDING' : 'SUCCESS'
    return {
      number: p.number,
      mine: ![203, 481].includes(p.number),
      reviewed: p.number === 203 ? [Math.floor(now / 1000) - 25 * 3600] : [],
      earlierReviews: false,
      decision: p.changes ? 'CHANGES_REQUESTED' : p.approved ? 'APPROVED' : 'REVIEW_REQUIRED',
      head: p.number.toString(16).padEnd(40, 'b'),
      state,
      moreChecks: false,
      checks: [
        { name: 'Type check', state: 'SUCCESS' },
        { name: 'Search integration tests', state },
        { name: 'Build', state: 'SUCCESS' },
      ],
    }
  })
}
