import { checks, labels, type Run } from '../factory/model.ts'
import type { Outcomes } from './factoryOutcomes.ts'
import type { Domain } from './knowledgeMap.ts'

// Only the repository graph feed crosses this boundary. A run's task must be visible first.
export type FactorySession = Pick<Run, 'id' | 'task' | 'stage'> & {
  approved: number | null
  designVersion?: number | null
  requirements?: { id: string; inTestPlan: boolean; inReview: boolean; passingTest?: boolean }[]
  architecture?: { kind: 'component' | 'api'; name: string; change: 'added' | 'removed' | 'edited' }[]
  commit?: string
  created?: number
  deliveredAt?: number
  repairReasons?: string[]
  files?: number
  check?: Run['check']
  checksPassed?: boolean
  review?: 'running' | 'passed' | 'incomplete'
  repairs?: ('checking' | 'verifying')[]
  branch?: string
}

type Node = (
  type: string,
  label: string,
  group: Domain,
  key: string,
  href: string | undefined,
  summary?: string,
) => string
type Link = (from: string, to: string, labels: [string, string]) => void

// Count explicit references across the full approved revision, even when the graph
// window or agent trace only has room for a few requirements.
function requirementSummary(run: FactorySession) {
  const refs = run.requirements
  if (!run.approved || !refs?.length || !['review', 'approving', 'approved'].includes(run.stage)) return
  const describe = (name: string, field: 'inTestPlan' | 'inReview') => {
    const missing = refs.filter((r) => !r[field])
    const count = refs.length - missing.length
    const ids = missing
      .slice(0, 3)
      .map((r) => r.id)
      .join(', ')
    const more = missing.length > 3 ? ' and ' + (missing.length - 3) + ' more' : ''
    const detail = ids ? ' No reference found for ' + ids + more + '.' : ''
    const noun = refs.length === 1 ? 'requirement ID' : 'requirement IDs'
    return `${name} mentions ${count} of ${refs.length} ${noun}.${detail}`
  }
  const missing = refs.filter(
    (r) => !run.checksPassed || !run.check || run.check === 'patch' || !r.passingTest,
  )
  const gaps =
    missing
      .map((r) => r.id)
      .slice(0, 6)
      .join(', ') + (missing.length > 6 ? ' and ' + (missing.length - 6) + ' more' : '')
  const tests = missing.length
    ? 'No passing test linked to ' + gaps + '.'
    : 'Every requirement ID has a linked passing test.'
  return [tests, describe('Test plan', 'inTestPlan'), describe('Review', 'inReview')].join('\n')
}

export function factoryGraph(
  run: FactorySession,
  title: string,
  repository: string,
  node: Node,
  link: Link,
  outcomes: Outcomes,
) {
  if (run.stage === 'discarded') return
  const href = '#/factory?run=' + encodeURIComponent(run.id)
  const incidentCount = outcomes.reduce((sum, o) => sum + o.incidents.length, 0)
  const delivery =
    run.stage === 'approved'
      ? outcomes.length
        ? `${outcomes.length} matching production deployment${outcomes.length === 1 ? '' : 's'} · ${incidentCount} linked incident${incidentCount === 1 ? '' : 's'}.`
        : 'No matching production deployment recorded.'
      : undefined
  const summary = [requirementSummary(run), delivery].filter(Boolean).join('\n')
  const session = node(
    'factory session',
    title + ' · ' + labels[run.stage],
    'Delivery',
    'session:' + run.id,
    href,
    summary,
  )
  link(session, run.task, ['For task', 'Factory session'])
  const reviewRefs: string[] = []
  const passing: string[] = []
  if (run.approved) {
    const key = 'spec:' + run.id + ':' + run.approved
    const specHref = href + '&view=spec'
    const spec = node(
      'specification',
      title + ' · Spec v' + (run.designVersion ?? run.approved),
      'Delivery',
      key,
      specHref,
      summary,
    )
    link(session, spec, ['Uses specification', 'Factory session'])
    // FR numbers repeat across tickets, runs and revisions. Never merge them by label.
    let plan: string | undefined
    for (const { id: ref, inTestPlan, inReview, passingTest } of run.requirements ?? []) {
      const requirement = node('requirement', ref + ' · ' + title, 'Product', key + ':' + ref, specHref)
      link(spec, requirement, ['Lists requirement', 'Specified in'])
      // A reference establishes a mention, never that a requirement passed.
      if (inTestPlan) {
        if (!plan) {
          plan = node('test plan', 'Test plan · ' + title, 'QA', 'plan:' + key, href + '&view=plan')
          link(session, plan, ['Has test plan', 'Factory session'])
        }
        link(plan, requirement, ['Mentions requirement', 'Mentioned in test plan'])
      }
      if (inReview) reviewRefs.push(requirement)
      if (passingTest && run.checksPassed && run.check && run.check !== 'patch') passing.push(requirement)
    }
  }
  for (const [index, from] of (run.repairs ?? []).entries()) {
    const reason = from === 'checking' ? 'Testing' : 'Review'
    const finding = run.repairReasons?.[index]
    const repair = node(
      'automatic repair',
      ['Repair ' + (index + 1), reason, finding === reason + ' finding' ? undefined : finding, title]
        .filter(Boolean)
        .join(' · '),
      'Code',
      'repair:' + run.id + ':' + index,
      href + '&view=activity',
    )
    link(session, repair, ['Requested repair', 'Factory session'])
  }
  // Prefer the actual patch to a shared checkout when tracing a path to a local branch.
  if (!run.files) {
    link(session, repository, ['Works in', 'Factory session'])
    return
  }
  const change = node(
    'code change',
    'Patch · ' + run.files + (run.files === 1 ? ' file' : ' files') + ' · ' + title,
    'Code',
    'patch:' + run.id,
    href,
  )
  link(session, change, ['Proposed change', 'Factory session'])
  link(session, repository, ['Works in', 'Factory session'])
  if (run.check) {
    const status = run.checksPassed ? 'Passed' : run.stage === 'checking' ? 'Checking' : 'Pass unconfirmed'
    const test = node(
      'test run',
      status + ' · ' + checks[run.check] + ' · ' + title,
      'QA',
      'checks:' + run.id,
      href + '&view=checks',
    )
    link(test, change, ['Checks change', 'Checks'])
    for (const req of passing) link(test, req, ['Passed named test for', 'Passing test'])
  }
  if (run.review) {
    const review = node(
      'code review',
      'Review ' + run.review + ' · ' + title,
      'Code',
      'review:' + run.id,
      href + '&view=review',
    )
    link(review, change, ['Reviews change', 'Code review'])
    for (const ref of reviewRefs) link(review, ref, ['Mentions requirement', 'Mentioned in review'])
  }
  for (const item of run.architecture ?? []) {
    const key = JSON.stringify([repository, item.kind, item.name])
    const declaration = node(item.kind, item.name, 'Architecture', 'declaration:' + key, undefined)
    const verb = { added: 'Adds', removed: 'Removes', edited: 'Edits' }[item.change]
    link(change, declaration, [verb + ' declaration', 'Touched by patch'])
  }
  if (run.stage === 'approved' && run.branch) {
    const branch = node('branch', 'Local · ' + run.branch, 'Code', 'branch:' + run.id, href)
    link(change, branch, ['Created local branch', 'Contains change'])
    link(branch, repository, ['Local branch in', 'Local branch'])
    if (run.commit) {
      const commit = node('commit', run.commit, 'Code', 'factory-commit:' + run.id, href)
      link(change, commit, ['Committed as', 'Factory patch'])
      link(branch, commit, ['Created at commit', 'Original local branch'])
      for (const { deployment, incidents } of outcomes) {
        link(session, deployment.id, ['Reached production', 'Factory session'])
        link(commit, deployment.id, ['Matched production deployment', 'Factory commit'])
        for (const incident of incidents)
          link(change, incident.id, ['Linked via production deployment', 'Factory change'])
      }
    }
  }
}
