import { moveDay } from '../design-system/dates.ts'
import { active } from '../domains/delivery/policy.ts'
import { baseline, simulate, type Simulation } from '../domains/delivery/simulation.ts'
import { scenarioEdges } from '../domains/workspace/scenarioEvidence.ts'
import { visibleKnowledge } from '../domains/workspace/knowledgeMap.ts'
import type { AgentSource } from './agentContext.ts'
import type { RecordItem } from '../workspace.ts'

export const asksScenario = (text: string) =>
  /\bwhat[ -]if\b|\bsimulate (?:delivery|a deadline|a delay)\b/i.test(text)
const unresolved = 'Choose an unambiguous project and change in Daily briefing → What if.'
function named(rows: RecordItem[], phrase: string) {
  const name = phrase
    .trim()
    .replace(/^["“]|[”"?.,]$/g, '')
    .trim()
    .toLowerCase()
  const matches = rows.filter((r) => r.title.trim().toLowerCase() === name)
  return matches.length === 1 ? matches[0] : undefined
}
function metrics({ own, measured, gap }: Simulation['before']) {
  return {
    target: own.target,
    openTasks: measured.basis.remaining,
    finish: own.finish,
    historicalRangeAtFixedHandoffs: own.historicalRange,
    daysLate: own.late,
    upstreamDate: own.gate || undefined,
    uncertain: own.unknown,
    scopeGap: gap,
    stalled: measured.stalled,
  }
}

// Chat can select one explicit hypothetical. It never prepares a write or guesses an ID.
export function scenarioQuestion(source: AgentSource, question: string) {
  if (!asksScenario(question)) return
  if (source.briefing?.missing.includes('graph evidence'))
    return { unavailable: 'Refresh graph evidence before simulating.' }
  const items = visibleKnowledge(source.items)
  const { today } = source
  const projects = items.filter((r) => r.kind === 'project' && active(r))
  const q = question
    .trim()
    .replace(/^what[ -]if (?:we |I )?/i, '')
    .replace(/[?.!]$/, '')
  const date =
    /^(?:move|extend|push|delay|change) (?:the )?(.+?)(?:['’]s)?(?: deadline| target)? (?:to|by) (\d{4}-\d{2}-\d{2}|(?:\d{1,3}|one|a) (?:days?|weeks?))$/i.exec(
      q,
    )
  const scope = /^(defer|plan|include) (.+) (?:for|in|from) (.+)$/i.exec(q)
  const dependency = /^(.+?) (depends on|no longer depends on) (.+)$/i.exec(q)
  const project = named(projects, date?.[1] ?? scope?.[3] ?? dependency?.[1] ?? '')
  if (!project) return { unavailable: unresolved }
  const draft = baseline(project)
  if (date) {
    const amount = date[2]
    if (amount.includes('-')) draft.target = amount
    else if (project.target) {
      const n = Number.parseInt(amount)
      if (n === 0) return { unavailable: unresolved }
      draft.target = moveDay(project.target, (Number.isNaN(n) ? 1 : n) * (/week/i.test(amount) ? 7 : 1))
    } else return { unavailable: 'This project has no saved deadline.' }
  } else if (scope) {
    const task = named(
      items.filter((r) => r.projectId === project.id && r.kind === 'issue' && active(r)),
      scope[2],
    )
    if (!task) return { unavailable: unresolved }
    draft[scope[1].toLowerCase() === 'defer' ? 'defer' : 'include'].push(task.id)
  } else if (dependency) {
    const parent = named(projects, dependency[3])
    if (!parent) return { unavailable: unresolved }
    if (/^no /i.test(dependency[2])) {
      const risks = items.filter(
        (r) =>
          r.kind === 'risk' &&
          active(r) &&
          r.category === 'Dependency' &&
          r.projectId === project.id &&
          r.sourceId === parent.id,
      )
      if (risks.length !== 1) return { unavailable: unresolved }
      draft.remove.push(risks[0].id)
    } else draft.add.push(parent.id)
  } else return { unavailable: unresolved }
  try {
    const edges = scenarioEdges(items, source.claims ?? [], today)
    const { before, after, edits, affected, shifted } = simulate(
      items,
      edges,
      draft,
      today,
      source.briefing?.calibration,
    )
    return {
      project: project.title.slice(0, 150),
      changes: edits.map((t) => t.slice(0, 220)),
      requiresApproval: true,
      current: metrics(before),
      proposed: metrics(after),
      completedIn14Days: before.measured.basis.priorWeek + before.measured.basis.recentWeek,
      tasksCrossingDeadline: shifted.length,
      downstream: affected.slice(0, 5).map((p) => ({
        title: p.title.slice(0, 100),
        target: p.after.target,
        currentDaysLate: p.before.late,
        proposedDaysLate: p.after.late,
        uncertain: p.before.unknown || p.after.unknown,
      })),
      affectedCount: affected.length,
    }
  } catch (e) {
    return { unavailable: (e as Error).message.slice(0, 200) }
  }
}
