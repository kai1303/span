import { z } from 'zod'

const event = { visit: z.int().min(0).max(199), day: z.iso.date() }
const date = z.union([z.iso.date(), z.literal('')])
const text = z
  .string()
  .max(4096)
  .refine((s) => !!s.trim())
const entry = z.discriminatedUnion('kind', [
  z.strictObject({ ...event, kind: z.literal('Draft'), compensation: text, start: date, deadline: date }),
  z.strictObject({ ...event, kind: z.literal('Sent') }),
  z.strictObject({ ...event, kind: z.literal('Response'), note: text }),
])
export const offerHistory = z.array(entry).max(500)
type Entry = z.infer<typeof entry>
export type OfferEdit = Exclude<Entry, { kind: 'Sent' }>
type History = { trail: { stage: string; day: string }[]; offers?: Entry[] }

export function offerSummary({ trail, offers }: History) {
  const visit = trail.map((s) => s.stage).lastIndexOf('Offer')
  const events = offers?.filter((e) => e.visit === visit) ?? []
  const terms = events.filter((e) => e.kind === 'Draft').at(-1)
  const exit = visit >= 0 ? trail[visit + 1] : undefined
  let status: string
  if (visit < 0) status = 'Pending interviews'
  else if (exit?.stage === 'Hired') status = 'Accepted'
  else if (exit?.stage === 'Offer declined') status = 'Declined'
  else if (exit) status = 'Closed'
  // Older offers had no terms or sent date. Keep their existing decision path.
  else if (!offers) status = 'Awaiting response'
  else status = !terms || events.at(-1)?.kind === 'Draft' ? 'Draft' : 'Sent'
  return { visit, terms, status, exit, canDecide: status === 'Sent' || status === 'Awaiting response' }
}

export function editError(edit: OfferEdit) {
  if (edit.kind === 'Response') return edit.note.trim() ? '' : 'Enter the candidate’s response.'
  if (!edit.compensation.trim()) return 'Enter the proposed compensation.'
  if (edit.start && edit.deadline && edit.deadline > edit.start)
    return 'Choose a response deadline on or before the start date.'
  return ''
}

export function validOffers({ trail, offers }: History) {
  if (!offers) return true
  let index = 0
  for (const [visit, step] of trail.entries()) {
    if (step.stage !== 'Offer') continue
    let day = step.day
    let sent = false
    let drafted = false
    while (offers[index]?.visit === visit) {
      const e = offers[index++]
      if (e.day < day) return false
      day = e.day
      if (e.kind === 'Draft') {
        if (editError(e)) return false
        drafted = true
        sent = false
      } else if (e.kind === 'Sent') {
        if (sent || !drafted) return false
        sent = true
      } else if (!sent) return false
    }
    const exit = trail[visit + 1]
    if (exit && (day > exit.day || (!sent && ['Hired', 'Offer declined'].includes(exit.stage)))) return false
  }
  return index === offers.length
}
