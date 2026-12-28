import type { RecordItem } from '../../workspace.ts'
import { due, planFor, stages, canAdvance, type Plan, type Task } from './onboarding/model.ts'
import {
  checks,
  defaultTaskOrder,
  pendingSystems,
  phase,
  ready,
  steps,
  type Departure,
} from './offboarding/model.ts'

export type Scope = 'onboarding' | 'offboarding' | 'both'
type Finding = {
  task: string
  owner: string
  date: string
  stage: string
  reason?: string
}
type Journey = {
  id: string
  name: string
  kind: Exclude<Scope, 'both'>
  current: string
  findings: Finding[]
}
const priorities = ['Overdue', 'Blocked', 'Due today', 'On track'] as const

function accessBlocker(task: Task) {
  const access = task.access!
  if (access.status === 'Granted') return 'Ask the employee to test access and record verification.'
  if (access.status === 'Requested') return 'Follow up on the access request.'
  const missing = [
    !task.owner && 'owner',
    !access.level.trim() && 'access level',
    access.binding && !access.binding.account && 'account',
  ].filter((value) => typeof value === 'string')
  return missing.length ? 'Set the ' + new Intl.ListFormat('en').format(missing) + ' to proceed.' : undefined
}

function onboarding(person: RecordItem, plan: Plan, today: string, owner: (id: string) => string): Journey {
  const current = stages[plan.stage]
  const findings: Finding[] = []
  if (!plan.start) {
    findings.push({
      task: 'Set a start date',
      owner: 'Me',
      date: '',
      stage: current,
      reason: 'Deadlines and stage advancement need a start date.',
    })
  }
  for (const [index, list] of plan.lists.entries()) {
    for (const task of list) {
      if (task.done) continue
      const date = due(plan, task)
      const reason =
        task.access && (index === plan.stage || (date && date <= today)) ? accessBlocker(task) : undefined
      if (reason || (date && date <= today)) {
        findings.push({ task: task.title, owner: owner(task.owner), date, stage: stages[index], reason })
      }
    }
  }
  if (canAdvance(plan) && plan.stage === stages.length - 1) {
    const date = plan.lists[plan.stage]
      .map((t) => due(plan, t))
      .sort()
      .at(-1)!
    if (date <= today)
      findings.push({ task: 'Confirm employment or extend probation', owner: 'Me', date, stage: current })
  }
  return { id: person.id, name: person.title, kind: 'onboarding', current, findings }
}

function offboarding(
  person: RecordItem,
  plan: Departure,
  today: string,
  owner: (id: string) => string,
): Journey {
  const index = phase(person, plan)
  const current = steps.at(index)!
  const date = plan.lastDay
  const lead = plan.owner ? owner(plan.owner) : 'Me'
  const findings: Finding[] = []
  const order = plan.taskOrder ?? defaultTaskOrder
  if (date <= today) {
    for (const key of order) {
      if (!plan[key])
        findings.push({
          task: checks[key],
          owner: lead,
          date,
          stage: steps[key === 'work' || key === 'knowledge' ? 0 : 2],
        })
    }
  }
  if (index === 1 || date <= today) {
    if (!plan.inventory)
      findings.push({
        task: checks.inventory,
        owner: lead,
        date,
        stage: steps[1],
        reason: 'Inventory confirmation is required for final review.',
      })
    for (const task of pendingSystems(person, plan)) {
      findings.push({
        task: task.title,
        owner: task.owner ? owner(task.owner) : lead,
        date,
        stage: steps[1],
        reason: 'Removal is unverified. Record removal or confirm no access.',
      })
    }
  }
  if (ready(person, plan) && date <= today)
    findings.push({ task: 'Confirm departure', owner: lead, date, stage: current })
  return { id: person.id, name: person.title, kind: 'offboarding', current, findings }
}

// Use saved checklist evidence only. A pending review says nothing about live provider membership.
export function scanJourneys(
  items: RecordItem[],
  today: string,
  scope: Scope,
  hires: ReadonlySet<string> = new Set(),
) {
  const people = items.filter((p) => p.kind === 'person')
  const names = new Map(people.map((p) => [p.id, p.title]))
  const owner = (id: string) => names.get(id) || 'Unassigned'
  const journeys: Journey[] = []
  for (const person of people) {
    if (person.offboarding) {
      if (scope !== 'onboarding' && !person.offboarding.completed)
        journeys.push(offboarding(person, person.offboarding, today, owner))
    } else if (scope !== 'offboarding' && (person.onboarding || hires.has(person.id))) {
      const plan = planFor(person)
      if (plan.stage < stages.length) journeys.push(onboarding(person, plan, today, owner))
    }
  }
  const rank = (f: Finding) => (f.date && f.date < today ? 0 : f.reason ? 1 : 2)
  const sorted = journeys
    .map((j) => {
      j.findings.sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date))
      const priority = j.findings.length ? rank(j.findings[0]) : 3
      return { ...j, priority, status: priorities[priority] }
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        (a.findings[0]?.date || '').localeCompare(b.findings[0]?.date || '') ||
        a.name.localeCompare(b.name),
    )
  return { today, scope, journeys: sorted }
}
export type JourneyScan = ReturnType<typeof scanJourneys>
