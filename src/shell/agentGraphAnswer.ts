import { knowledgeNames } from '../domains/workspace/knowledge.ts'
import type { evidence } from './agentEvidence.ts'

type Context = NonNullable<ReturnType<typeof evidence>>
type Trace = Extract<NonNullable<Context['graphTrace']>, { path: unknown }>
type Step = Trace['path'][number]
type Point = Step['from']

// Only join endpoints in the current, scoped projection. Never consult a past
// answer or widen a partial trace with a workspace lookup.
function same(a: Point, b: Point) {
  return a.type === b.type && a.domain === b.domain && a.title === b.title && a.href === b.href
}

function plain(value: string) {
  return value.replace(/\s+/g, ' ').replace(/[\\`*_{}[\]()<>|~!]/g, '\\$&')
}

function label(point: Point) {
  const text = plain(point.title)
  return point.href && /^#\/[\w-]+\/[\w-]+$/.test(point.href) ? '[' + text + '](' + point.href + ')' : text
}

const single = <T>(items: T[]) => (items.length === 1 ? items[0] : undefined)

export function graphAnswer(context: Context, question: string) {
  const trace = context.graphTrace
  if (!trace || !('path' in trace) || !trace.example || trace.mode !== 'Related' || trace.incident) return
  const root = trace.origin
  if (!root || 'memberCount' in root || !trace.path.length) return
  const { path, partial } = trace
  // Projected labels are truncated at 92 characters. Do not join on a prefix.
  if (path.some((e) => e.from.title.length >= 92 || e.to.title.length >= 92)) return
  const q = question.trim().toLowerCase()
  const name = root.title.split(' · ')[0].toLowerCase()
  if (!name || !q.includes(name) || !/^(who|what|which|where|did|does|is|show|list|trace)\b/.test(q)) return
  // Leave open-ended, historical and compound requests with unsupported clauses to Codex.
  const intent = q.replace(name, ' ').replace(/\bruntime container\b/g, 'container')
  const terms = intent.match(/[\p{L}\p{N}_]+/gu) ?? []
  const common =
    'who what which where did does is are was show list trace the a an it its this that and to of on in for from give name please include cite source sources each link links'
  function covers(vocabulary: string) {
    const allowed = new Set((common + ' ' + vocabulary).split(' '))
    return terms.every((t) => allowed.has(t))
  }
  const used = new Set<Step>()
  function edges(point: Point, relation: string, reverse = false, type?: string) {
    return path.filter(
      (e) =>
        e.relation === relation &&
        same(reverse ? e.to : e.from, point) &&
        (!type || (reverse ? e.from : e.to).type === type),
    )
  }
  function one(point: Point, relation: string, reverse = false, type?: string) {
    const edge = single(edges(point, relation, reverse, type))
    if (!edge) return
    used.add(edge)
    return reverse ? edge.from : edge.to
  }
  function source(step: Step) {
    const n = path.indexOf(step) + 1
    const claim = context.knowledge.find((c) => c.steps?.includes(n))
    if (claim) return knowledgeNames[claim.app]
    if (step.source && step.source !== 'Example') return plain(step.source)
    return step.from.href && step.to.href ? 'Span records' : 'Example graph'
  }
  function answer(text: string) {
    const sources = [...new Set([...used].map(source))].filter((s) => s !== 'Example graph')
    return (
      text +
      '\n\n_Local example graph' +
      (partial ? ' · partial trace' : '') +
      (sources.length ? ' · ' + sources.join(' · ') : '') +
      '_'
    )
  }
  const title = label(root)
  if (root.type === 'project' && /\b(feature|requirement|criterion|criteria)\b/.test(intent)) {
    if (
      !covers('project feature specify specifies requirement satisfy satisfies acceptance criterion criteria')
    )
      return
    const feature = one(root, 'specifies', false, 'feature')
    const requirement = feature && one(feature, 'satisfies')
    const criterion = requirement && one(requirement, 'hasCriterion')
    if (!feature || !requirement || !criterion) return
    return answer(
      `${title} specifies **${label(feature)}**, which satisfies **${label(requirement)}**.\n\n` +
        `The acceptance criterion is “${label(criterion)}”.`,
    )
  }
  if (
    ['feature', 'project'].includes(root.type) &&
    /\b(own\w*|team|objective|goal|responsible)\b/.test(intent)
  ) {
    if (
      !covers('project feature specifies specify owns owner team responsible objective goal supports support')
    )
      return
    const project = root.type === 'project' ? root : one(root, 'specifies', true, 'project')
    if (!project) return
    const owner = one(project, 'ownedBy')
    const goal = one(project, 'supports')
    const teams = edges(project, 'responsibleFor', true, 'team')
    if (
      !owner ||
      (!goal && /\b(objective|goal)\b/.test(intent)) ||
      (!teams.length && /\b(team|responsible)\b/.test(intent))
    )
      return
    teams.forEach((e) => used.add(e))
    const feature = root.type === 'feature' ? `, which specifies ${title}` : ''
    const lines = [`**${label(owner)}** owns ${label(project)}${feature}.`]
    if (teams.length) {
      const names = teams.map((e) => label(e.from)).join(' and ')
      lines.push(`${names} ${teams.length === 1 ? 'is' : 'are'} responsible for the project.`)
    }
    if (goal) lines.push(`The project supports **${label(goal)}**.`)
    return answer(lines.join(' '))
  }
  if (root.type === 'test run' && /\b(test\w*|build|pass\w*|fail\w*|verif\w*)\b/.test(intent)) {
    if (!covers('test run tested build case passed pass passing failed fail failing verifies verify')) return
    const build = one(root, 'testsBuild')
    const result = single([...edges(root, 'passedTest'), ...edges(root, 'failedTest')])
    if (!build || !result) return
    used.add(result)
    const checks = edges(result.to, 'verifies')
    if (!checks.length) return
    checks.forEach((e) => used.add(e))
    const outcome = result.relation === 'passedTest' ? 'passed' : 'failed'
    const verified = checks.map((e) => `“${label(e.to)}”`).join(' and ')
    return answer(
      `${title} tested **${label(build)}**. **${label(result.to)}** ${outcome}.\n\nIt verifies ${verified}.`,
    )
  }
  if (root.type === 'queue' && /\b(publish\w*|consum\w*)\b/.test(intent)) {
    if (
      partial ||
      !covers(
        'queue service services publish publishes publishers consume consumes consumers consumer publisher direct directly team teams maintains maintain maintaining',
      )
    )
      return
    const withTeams = /\b(teams?|maintain\w*)\b/.test(intent)
    const lines: string[] = []
    for (const [pattern, relation, verb] of [
      [/\bpublish\w*/, 'publishesTo', 'publishes to'],
      [/\bconsum\w*/, 'consumesFrom', 'consumes from'],
    ] as const) {
      if (!pattern.test(intent)) continue
      const matches = edges(root, relation, true, 'service')
      if (!matches.length) return
      for (const e of matches) {
        used.add(e)
        const team = withTeams && one(e.from, 'maintains', true, 'team')
        if (withTeams && !team) return
        const owner = team ? ' Maintained by **' + label(team) + '**.' : ''
        lines.push('- ' + label(e.from) + ' ' + verb + ' ' + title + ' (' + source(e) + ').' + owner)
      }
    }
    if (lines.length) return answer(lines.join('\n'))
  }
  if (root.type === 'pod' && /\b(node|hosts?|run\w*|scheduled|where)\b/.test(intent)) {
    if (/\b(container|service|owns?|owner|team|maintain\w*)\b/.test(intent)) {
      if (
        partial ||
        !covers(
          'node pod hosts host runs run scheduled container service owns owner team maintains maintain maintaining',
        )
      )
        return
      const host = one(root, 'scheduledOn')
      const runtimes = edges(root, 'containsContainer').flatMap((container) =>
        edges(container.to, 'runsService', false, 'service').map((runtime) => ({ container, runtime })),
      )
      const pair = single(runtimes)
      if (!host || !pair) return
      const { container, runtime } = pair
      used.add(container)
      used.add(runtime)
      const lines = [
        title +
          ' is scheduled on **' +
          label(host) +
          '**. ' +
          label(container.to) +
          ' runs **' +
          label(runtime.to) +
          '**.',
      ]
      if (/\b(owner|owns?)\b/.test(intent)) {
        const owner = one(runtime.to, 'ownedBy')
        if (!owner) return
        lines.push('Service owner: ' + label(owner) + '.')
      }
      if (/\b(team|maintain\w*)\b/.test(intent)) {
        const team = one(runtime.to, 'maintains', true, 'team')
        if (!team) return
        lines.push('Maintaining team: ' + label(team) + '.')
      }
      return answer(lines.join('\n\n'))
    }
    if (!covers('node pod hosts host runs run scheduled cluster namespace')) return
    const host = one(root, 'scheduledOn')
    if (host) return answer(title + ' is scheduled on **' + label(host) + '**.')
  }
  if (root.type === 'incident' && /\b(root cause|postmortem)\b/.test(intent)) {
    if (
      partial ||
      !covers(
        'incident root cause postmortem reviewed recorded affected service fixed recovery deployment causal version',
      )
    )
      return
    const cause = one(root, 'incidentCause')
    const review = one(root, 'reviewsIncident', true)
    if (!cause || !review) return
    const lines = [
      `The recorded cause of ${title} was **${label(cause)}**. The postmortem was **${label(review)}**.`,
    ]
    if (/\b(affected|service)\b/.test(intent)) {
      const service = one(root, 'affects', false, 'service')
      if (!service) return
      lines.push('Affected service: ' + label(service) + '.')
    }
    if (/\b(causal|deployment|version)\b/.test(intent)) {
      const causal = one(root, 'causedBy', false, 'deployment')
      if (!causal) return
      lines.push('Causal deployment: ' + label(causal) + '.')
    }
    if (/\b(fixed|recovery)\b/.test(intent)) {
      const fix = one(root, 'fixes', true, 'deployment')
      if (!fix) return
      lines.push('Recorded fix: ' + label(fix) + '.')
    }
    return answer(lines.join('\n\n'))
  }
  if (root.type === 'service' && /\bmaintain\w*\b/.test(intent)) {
    if (!covers('team maintain maintains service department part')) return
    const team = one(root, 'maintains', true, 'team')
    const department = team && one(team, 'partOf')
    if (team && (department || !intent.includes('department'))) {
      const group = department ? ` and belongs to **${label(department)}**` : ''
      return answer(`**${label(team)}** maintains ${title}${group}.`)
    }
  }
  if (!/\b(production|deploy\w*|ship\w*|release|environment|outcome)\b/.test(intent)) return
  // A matching service name or shared environment is insufficient. The release
  // and the implementing commit must both be linked to this same deployment.
  if (
    !covers(
      'production reach reached ship shipped pull request pr commit release deployment deploy deployed service environment outcome recorded requirement flag missing evidence',
    )
  )
    return
  let deployment: Point
  let change = ''
  if (root.type === 'requirement' || root.type === 'pull request') {
    const pull = root.type === 'pull request' ? root : one(root, 'implements', true, 'pull request')
    const commit = pull && one(pull, 'mergedAs')
    const rollout = commit && one(commit, 'rollsOut', true, 'deployment')
    const release = rollout && one(rollout, 'rollsOut', false, 'release')
    if (!pull || !commit || !rollout || !release) return
    deployment = rollout
    const implementsRequirement = root.type === 'requirement' ? ` implements ${title} and` : ''
    change =
      `\n\n${label(pull)}${implementsRequirement} merged as ` +
      '`' +
      plain(commit.title.slice(0, 8)) +
      '`. ' +
      `${label(deployment)} rolled out that commit and **${label(release)}**.`
  } else if (root.type === 'deployment' && !/\b(release|pull|pr|commit|requirement)\b/.test(intent))
    deployment = root
  else return
  const service = one(deployment, 'deployedTo')
  const env = one(deployment, 'targetsEnvironment')
  const row =
    deployment.href &&
    single(context.records.filter((r) => r.href === deployment.href && r.type === 'deployment'))
  if (!row || !service || !env || env.title !== row.environment || row.outcome !== 'Deployed') return
  if (intent.includes('production') && row.environment !== 'Production') return
  const confirmation = change && intent.includes('production') ? 'Yes. ' : ''
  return answer(
    `${confirmation}${label(deployment)} reached **${label(service)}** in **${label(env)}**. The recorded outcome is **Deployed**.${change}`,
  )
}
