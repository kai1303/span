import { offerHistory, offerSummary, validOffers } from './offers.ts'
import { screeningSchema, screeningPlan } from './screening.ts'
import { z } from 'zod'
import { draftItem, type RecordItem } from '../../workspace.ts'

export const rounds = ['Screening', 'Technical', 'System design', 'Behavioral'] as const
export const pipeline = ['Sourced', 'CV screening', ...rounds, 'Offer'] as const
export const outcomes = ['Hired', 'Rejected', 'Withdrawn', 'Offer declined'] as const
export const stages = [...pipeline, ...outcomes] as const
export const sources = [
  'CV',
  'LinkedIn',
  'GitHub',
  'Referral',
  'Inbound',
  'Direct outreach',
  'Recruiter',
  'Other',
] as const
export const recommendations = ['Strong yes', 'Yes', 'No', 'Strong no'] as const
export type Stage = (typeof stages)[number]
const day = z.iso.date()
const text = z.string().max(4096)
const note = text.refine((v) => !!v.trim())
const url = z.union([
  z.literal(''),
  z
    .url({ protocol: /^https$/ })
    .max(4096)
    .refine((v) => {
      const u = URL.parse(v)
      return !!u && !u.username && !u.password
    }),
])
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const roundSettings = z.strictObject({
  disabled: z.boolean().optional(),
  round: z.enum(rounds),
  interviewer: z.string().max(200),
  minutes: z.int().min(1).max(480),
  focus: z.string().max(1000),
})
export type RoundSettings = z.infer<typeof roundSettings>
export function interviewPlan(p?: Position): RoundSettings[] {
  return p?.position.rounds ?? rounds.map((round) => ({ round, interviewer: '', minutes: 45, focus: '' }))
}
export function activeRounds(p?: Position) {
  return interviewPlan(p).filter((r) => !r.disabled)
}
export const positionSchema = z.strictObject({
  screening: screeningPlan.optional(),
  rounds: z
    .array(roundSettings)
    .length(rounds.length)
    .refine((rs) => rs.some((r) => !r.disabled))
    .refine((rs) => new Set(rs.map((r) => r.round)).size === rounds.length)
    .optional(),
  seats: z.int().min(1).max(10000),
  skills: text,
  state: z.enum(['Open', 'Paused', 'Closed']),
})
export const ratingsSchema = z
  .array(
    z.strictObject({
      criterion: z.string().trim().min(1).max(80),
      score: z.int().min(1).max(5),
      note: text,
    }),
  )
  .max(12)
  .refine((rows) => new Set(rows.map((r) => r.criterion.toLowerCase())).size === rows.length)
export type Rating = z.infer<typeof ratingsSchema>[number]
const interviewSchema = z
  .strictObject({
    round: z.enum(rounds),
    day,
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    interviewer: note,
    minutes: z.int().min(1).max(480),
    canceled: z.boolean(),
    review: z
      .strictObject({
        at: z.int().positive(),
        score: z.int().min(1).max(5),
        recommendation: z.enum(['', ...recommendations]).refine((value): boolean => value !== ''),
        feedback: note,
        strengths: text.optional(),
        concerns: text.optional(),
        ratings: ratingsSchema.optional(),
      })
      .optional(),
  })
  .refine((i) => !i.review || !i.canceled)
export const cvPdfSchema = z.strictObject({
  name: z
    .string()
    .max(255)
    .regex(/^[^/\\\0]+\.pdf$/i),
  base64: z.string().max(6990508).startsWith('JVBERi0').pipe(z.base64()),
})
export type CvPdf = z.infer<typeof cvPdfSchema>
export const candidateSchema = z
  .strictObject({
    positionId: z.union([id, z.literal('')]),
    source: z.enum(sources),
    email: text,
    linkedin: url,
    github: url,
    cv: url,
    cvPdf: cvPdfSchema.optional(),
    skills: text,
    next: text,
    followUp: z.union([day, z.literal('')]),
    reason: text,
    memberId: id.optional(),
    offers: offerHistory.optional(),
    screening: screeningSchema.optional(),
    outreach: z.array(z.strictObject({ day, note })).max(500),
    interviews: z.array(interviewSchema).max(200),
    trail: z
      .array(z.strictObject({ stage: z.enum(stages), day }))
      .min(1)
      .max(200),
  })
  .refine((c) => !c.cvPdf || !c.cv)
  .refine(validOffers)
export type CandidateData = z.infer<typeof candidateSchema>
export type PositionData = z.infer<typeof positionSchema>
export type Interview = z.infer<typeof interviewSchema>
export type Candidate = RecordItem & { candidate: z.infer<typeof candidateSchema> }
export type Position = RecordItem & { position: z.infer<typeof positionSchema> }
export const isHiring = (r: RecordItem) => r.kind === 'candidate' || r.kind === 'position'
export const current = (r: Candidate) => r.candidate.trail.at(-1)!
export const active = (r: Candidate) => pipeline.some((s) => s === current(r).stage)
export function newPosition(): Position {
  return { ...draftItem('position'), position: { skills: '', state: 'Open', seats: 1 } }
}
export function newCandidate(day: string, positionId = ''): Candidate {
  return {
    ...draftItem('candidate'),
    candidate: {
      positionId,
      source: 'CV',
      email: '',
      linkedin: '',
      github: '',
      cv: '',
      skills: '',
      next: '',
      followUp: '',
      reason: '',
      outreach: [],
      interviews: [],
      trail: [{ stage: 'Sourced', day }],
    },
  }
}
export function move(r: Candidate, stage: Stage, day: string, reason = ''): Candidate {
  const c = r.candidate
  if (!active(r) || stage === current(r).stage) throw Error('Choose another active stage.')
  if (day < current(r).day) throw Error('Choose a date after the last stage change.')
  if (['Hired', 'Offer declined'].includes(stage) && current(r).stage !== 'Offer')
    throw Error('Record an offer first.')
  if (day < (c.offers?.at(-1)?.day ?? '')) throw Error('Choose a date on or after the last offer update.')
  if (['Hired', 'Offer declined'].includes(stage) && !offerSummary(c).canDecide)
    throw Error('Mark the latest offer as sent before recording a decision.')
  const closed = outcomes.some((s) => s === stage)
  if (closed && stage !== 'Hired' && !reason.trim()) throw Error('Enter the reason for this decision.')
  return {
    ...r,
    candidate: {
      ...c,
      reason,
      ...(stage === 'Offer' ? { offers: c.offers ?? [] } : {}),
      trail: [...c.trail, { stage, day }],
      ...(closed ? { next: '', followUp: '' } : {}),
    },
  }
}
export function matchSkills(skills: string, required: string) {
  const tags = (v: string) => [
    ...new Set(
      v
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  ]
  const have = new Set(tags(skills)),
    needs = tags(required)
  return {
    total: needs.length,
    matched: needs.filter((t) => have.has(t)),
    missing: needs.filter((t) => !have.has(t)),
  }
}
export function validateHiring(row: RecordItem) {
  if (row.kind === 'position' && !positionSchema.safeParse(row.position).success)
    throw Error('Enter a valid position with 1–10,000 seats.')
  if (row.kind === 'candidate' && !candidateSchema.safeParse(row.candidate).success)
    throw Error('Check the profile links, interview details and dates. Use HTTPS links.')
}
