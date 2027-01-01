import { reviewChat } from './reviewChat.ts'
import { reviewFeedback, runStatus, stages, streaming, visitActivity, type Run, type Visit } from './model.ts'

type Entry = {
  id: string
  name: string
  task: string
  step: number
  total: number
  state: 'working' | 'waiting' | 'done' | 'error'
  prompt?: string
  label?: string
  section?: 'Changes'
}

// Explorer keeps every session, including cancelled runs and older deliveries.
export function sessionActivity(run: Run): Entry['state'] | 'stopped' {
  if (streaming(run)) return 'working'
  if (run.stage === 'approved') return 'done'
  if (run.stage === 'review' && run.error) return 'error'
  if (run.stage === 'review' || run.stage === 'specReview' || reviewFeedback(run)) return 'waiting'
  return run.stage === 'failed' ? 'error' : 'stopped'
}

// Visits arrive oldest first. A single run can have both Coding and Testing at work.
export function factoryTeam(visits: Visit[], stage = '') {
  const errors: Entry[] = []
  const waiting: Entry[] = []
  const working: Entry[] = []
  const outdated: Entry[] = []
  let delivery: Entry | undefined
  for (const visit of visits) {
    const { run, id, index } = visit
    if (stage && visit.stage.name !== stage) continue
    const busy = visitActivity(visit) === 'working'
    if (!busy && !visit.current) continue
    const state = busy ? 'working' : sessionActivity(run)
    if (!busy && state === 'working') continue
    const agent = { id, name: visit.stage.name, task: run.title, step: index + 1, total: stages.length }
    if (busy) working.push({ ...agent, state: 'working' })
    else if (state === 'error') {
      errors.push({
        ...agent,
        state: 'error',
        prompt: run.error || runStatus(run),
        label: run.stage === 'review' ? 'Open review' : 'Inspect failure',
      })
    } else if (state === 'done') delivery = { ...agent, state: 'done' }
    else if (run.stage === 'specReview') {
      waiting.push({ ...agent, state: 'waiting', prompt: runStatus(run), label: 'Open Intake' })
    } else if (state === 'waiting') {
      const review = reviewChat(visit)
      const patch = review.ready && !run.error
      const group = review.outdated ? outdated : waiting
      group.push({
        ...agent,
        state: 'waiting',
        prompt: review.status,
        label: patch ? 'Review patch' : 'Open review',
        section: patch ? 'Changes' : undefined,
      })
    }
  }
  // Keep the most recently started approved run for context, without listing the whole archive.
  return [...errors, ...waiting, ...working, ...outdated, ...(delivery ? [delivery] : [])]
}

// Keep active rows in visit order as their states change. The summary still prioritizes alerts.
export function factoryActivity(visits: Visit[], stage = '') {
  const byId = new Map(visits.map((visit) => [visit.id, visit]))
  return factoryTeam(visits, stage)
    .map((agent) => ({ ...agent, visit: byId.get(agent.id)! }))
    .sort(
      (a, b) =>
        Number(a.state === 'done') - Number(b.state === 'done') ||
        a.visit.slot - b.visit.slot ||
        a.visit.order - b.visit.order,
    )
}
