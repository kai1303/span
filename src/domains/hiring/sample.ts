import { localScreen, rulesFor } from './screening.ts'
import {
  newCandidate,
  newPosition,
  pipeline,
  type Stage,
  type Position,
  type Candidate,
  type CandidateData,
} from './model.ts'
import { moveDay } from '../../design-system/dates.ts'

export const sampleCv = [
  'Platform engineer · 2022–2026',
  'Built a Go service that processes payment events with idempotent retries.',
  'Migrated twelve workloads to K8s and added readiness probes for staged rollouts.',
  'Frontend work · 2020–2022',
  'Developed a React dashboard in TypeScript for incident response.',
].join('\n')

const exampleCvs: Record<string, string> = {
  'opening-0': sampleCv,
  'opening-1': 'Designed checkout flows in Figma.\nPrototyping and usability testing for a mobile app.',
  'opening-2': 'Built React components in TypeScript and maintained a design system.',
}

export function sampleDocument(row: Candidate) {
  return row.id.startsWith('applicant-') ? exampleCvs[row.candidate.positionId] : undefined
}

export function sampleHiring(today: string) {
  const updated = Date.now()
  const positions: Position[] = ['Platform engineer', 'Product designer', 'Frontend engineer'].map(
    (title, index) => ({
      ...newPosition(),
      id: 'opening-' + index,
      title,
      updated,
      position: {
        state: 'Open' as const,
        seats: index === 0 ? 2 : 1,
        skills: ['Go, Kubernetes, SQL', 'Figma, Prototyping', 'TypeScript, React'][index],
      },
    }),
  )
  positions[0].position.screening = {
    method: 'manual' as const,
    rules: [
      { label: 'Go', priority: 'Required' as const, detail: 'Built and maintained a production service.' },
      {
        label: 'Kubernetes',
        priority: 'Required' as const,
        detail: 'Look for ownership of a production rollout and how failures were handled.',
      },
      {
        label: 'SQL',
        priority: 'Required' as const,
        detail: 'Optimized queries or investigated production data issues.',
      },
      {
        label: 'Terraform',
        priority: 'Preferred' as const,
        detail: 'Managed infrastructure changes with code review.',
      },
      {
        label: 'TypeScript',
        priority: 'Preferred' as const,
        detail: 'Built a typed client or internal dashboard.',
      },
      { label: 'React', priority: 'Preferred' as const, detail: 'Shipped an interface for other engineers.' },
    ],
  }
  const when = (n: number) => moveDay(today, n)
  function candidate(
    title: string,
    index: number,
    source: CandidateData['source'],
    stage: Stage,
    offset: number,
    next: string,
    exit?: 'Rejected' | 'Withdrawn' | 'Offer declined',
  ): Candidate {
    const job = positions[index]
    const row = newCandidate(when(offset), job.id)
    const c = row.candidate
    c.skills = ['Go, SQL', 'Figma, Research', 'React, TypeScript'][index]
    c.source = source
    c.trail = pipeline
      .slice(0, pipeline.findIndex((s) => s === stage) + 1)
      .map((stage, i, a) => ({ stage, day: when(offset - 3 * (a.length - 1 - i)) }))
    if (stage === 'Offer') {
      const visit = c.trail.length - 1
      const draft = {
        kind: 'Draft' as const,
        visit,
        day: when(offset),
        compensation: 'USD 135,000 / year',
        start: when(28),
        deadline: when(offset + 7),
      }
      c.offers = [draft, { kind: 'Sent', visit, day: draft.day }]
      if (!exit)
        c.offers.push(
          { kind: 'Response', visit, day: when(offset + 1), note: 'Asked to start one week later.' },
          { ...draft, day: when(offset + 2), start: when(35) },
          { kind: 'Sent', visit, day: when(offset + 2) },
        )
    }
    if (exit) {
      c.trail.push({ stage: exit, day: when(offset + 1) })
      c.reason = exit === 'Rejected' ? 'Looking for more production experience.' : 'Accepted another role.'
    }
    c.next = next
    if (next) c.followUp = when(offset + 3)
    return { ...row, title, id: 'applicant-' + title.split(' ')[0].toLowerCase(), updated }
  }
  const rows = [
    candidate('Alex Morgan', 0, 'Referral', 'Technical', -4, 'Send the take-home review'),
    candidate('Jules Rivera', 2, 'LinkedIn', 'Screening', -1, 'Confirm availability'),
    candidate('Nina Shah', 0, 'GitHub', 'System design', -2, 'Collect panel feedback'),
    candidate('Sam Lee', 1, 'Inbound', 'Behavioral', -1, 'Schedule a debrief'),
    candidate('Kai Brooks', 2, 'Referral', 'Offer', -3, 'Check in on the offer'),
    candidate('Elena Park', 1, 'LinkedIn', 'Sourced', -5, 'Send an introduction'),
    candidate('Max Scott', 0, 'GitHub', 'Technical', -7, '', 'Rejected'),
    candidate('Dana Ellis', 2, 'Inbound', 'Screening', -5, '', 'Withdrawn'),
    candidate('Ira Wong', 0, 'LinkedIn', 'Offer', -6, '', 'Offer declined'),
    candidate('Taylor Reed', 0, 'GitHub', 'CV screening', -1, 'Discuss the role'),
    candidate('Riley Chen', 2, 'Inbound', 'Technical', -3, 'Review code sample'),
    candidate('Jo Kim', 1, 'Referral', 'Screening', -2, 'Share the interview plan'),
  ]
  for (const row of rows) {
    const candidate = row.candidate
    if (row.id === 'applicant-elena') continue
    const job = positions.find((p) => p.id === candidate.positionId)!
    candidate.screening = localScreen(
      exampleCvs[job.id],
      rulesFor(job).rules.map((r) => r.label),
      job,
      candidate.trail[0].day,
    )
  }
  rows[0].candidate.outreach.push({ day: when(-7), note: 'Shared the role and interview plan.' })
  for (const [n, round, offset, time, interviewer] of [
    [0, 'Technical', -1, '14:00', 'Leo Tran'],
    [1, 'Screening', 0, '11:00', 'Maya Chen'],
    [2, 'System design', 0, '15:30', 'Leo Tran'],
    [3, 'Behavioral', 1, '10:00', 'Maya Chen'],
  ] as const) {
    const day = when(offset)
    rows[n].candidate.interviews.push({
      round,
      day,
      time,
      interviewer,
      minutes: 45,
      canceled: false,
    })
  }
  rows[10].candidate.outreach.push({
    day: when(-5),
    note: 'Confirmed the technical interview and shared the coding exercise.',
  })
  const technical = { round: 'Technical', day: when(-3), minutes: 45, canceled: false } as const
  rows[10].candidate.interviews.push(
    {
      ...technical,
      time: '14:00',
      interviewer: 'Leo Tran',
      review: {
        at: new Date(when(-3) + 'T15:10').getTime(),
        score: 3,
        recommendation: 'No',
        feedback: 'The search worked for a single request, but the results could be out of date.',
        ratings: [
          { criterion: 'Problem solving', score: 4, note: 'Broke the search into small functions.' },
          { criterion: 'Testing', score: 3, note: 'Missed the out-of-order response case.' },
          { criterion: 'Async handling', score: 2, note: 'A stale response replaced newer results.' },
        ],
      },
    },
    {
      ...technical,
      time: '10:00',
      interviewer: 'Maya Chen',
      review: {
        at: new Date(when(-3) + 'T11:15').getTime(),
        score: 4,
        recommendation: 'Yes',
        feedback: 'Walked through the search component and explained how to handle stale responses.',
        strengths: 'Tested slow requests and empty results without prompting.',
        concerns: 'Needed a hint to restore keyboard focus after clearing the search.',
        ratings: [
          { criterion: 'Problem solving', score: 4, note: 'Separated the search logic from the view.' },
          { criterion: 'Testing', score: 4, note: 'Covered empty results and network errors.' },
          { criterion: 'Async handling', score: 4, note: 'Tested slow requests independently.' },
        ],
      },
    },
    {
      round: 'Screening',
      day: when(-6),
      time: '09:00',
      minutes: 45,
      interviewer: 'Ana Lee',
      canceled: false,
      review: {
        at: new Date(when(-6) + 'T10:00').getTime(),
        score: 5,
        recommendation: 'Yes',
        feedback: 'Explained the accessibility work on a recent search project.',
      },
    },
  )
  return [...positions, ...rows]
}
