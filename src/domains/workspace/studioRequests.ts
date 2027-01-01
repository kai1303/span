import type { AgentProfile } from './agentProfiles.ts'
import type { Permissions, Prices, Version } from './studioFeatures.ts'

export type StudioSkill = { agent: AgentProfile['agent']; name: string; id: string }
export type TestContext = {
  skill?: StudioSkill
  input: string
  knowledge: string
  memory: string
  tools: boolean
}
export const blankTest: TestContext = { input: '', knowledge: '', memory: '', tools: false }

export function testRequest(profile: AgentProfile, context: TestContext) {
  const { input, knowledge, memory, tools } = context
  const question = [
    profile.instructions.trim(),
    memory.trim() && 'Agent notes\n' + memory.trim(),
    'Test input\n' + input.trim(),
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    agent: profile.agent,
    ...(context.skill?.agent === profile.agent && { skill: context.skill }),
    question,
    ...(knowledge.trim() && { quote: knowledge.trim() }),
    ...(tools && profile.agent === 'codex' && { spanMcp: true }),
  }
}

export type Scenario = { name: string; input: string; expected: string }

export function suiteProblem(scenarios: Scenario[]) {
  const names = new Set<string>()
  if (scenarios.length > 10) return 'Keep up to 10 scenarios.'
  for (const scenario of scenarios) {
    const name = scenario.name.trim().toLowerCase()
    if (!name || !scenario.input.trim()) return 'Give each scenario a name and sample input.'
    if (names.has(name)) return 'Give each scenario a different name.'
    names.add(name)
  }
  return ''
}

export type TestJob = {
  parent?: number
  delegate?: string
  request: ReturnType<typeof testRequest>
  input: string
  scenario?: Pick<Scenario, 'name' | 'expected'>
}

export function suiteJobs(profile: AgentProfile, context: TestContext, scenarios: Scenario[]): TestJob[] {
  if (suiteProblem(scenarios)) return []
  return scenarios.map(({ name, input, expected }) => ({
    request: testRequest(profile, { ...context, input, tools: false }),
    input,
    scenario: { name: name.trim(), expected: expected.trim() },
  }))
}

export type TestRun = TestJob & {
  elapsed?: number
  at?: number
  number: number
  output: string
  status: 'Completed' | 'Stopped' | 'Failed'
  error: string
}

export function scenarioResult(run: TestRun) {
  const expected = run.scenario?.expected.trim()
  if (run.status !== 'Completed' || !expected) return run.status
  return run.output.toLowerCase().includes(expected.toLowerCase()) ? 'Matched' : 'No match'
}

export function requestText(request: TestRun['request']) {
  return [
    request.skill && 'Skill · ' + request.skill.name,
    request.question,
    request.quote && 'Reference excerpt\n' + request.quote,
    request.spanMcp && 'Span MCP enabled',
  ]
    .filter(Boolean)
    .join('\n\n')
}

// History stores instructions and memory together. Strip only the known input suffix.
function prompt({ request, input }: TestRun) {
  const suffix = '\n\nTest input\n' + input.trim()
  return request.question.endsWith(suffix) ? request.question.slice(0, -suffix.length) : request.question
}

export function runChanges(first: TestRun, second: TestRun) {
  const changes: string[] = []
  if (first.request.agent !== second.request.agent) changes.push('Provider')
  if (first.request.skill?.id !== second.request.skill?.id) changes.push('Skill')
  if (first.input.trim() !== second.input.trim()) changes.push('Input')
  if (prompt(first) !== prompt(second)) changes.push('Instructions or memory')
  if ((first.request.quote ?? '') !== (second.request.quote ?? '')) changes.push('Knowledge')
  if (!!first.request.spanMcp !== !!second.request.spanMcp) changes.push('Span MCP')
  if (first.status !== second.status) changes.push('Status')
  if (first.output !== second.output) changes.push('Response')
  if (first.error !== second.error) changes.push('Error')
  return changes
}

export type StudioData = Pick<TestContext, 'knowledge' | 'memory'> & {
  links?: string[]
  skill?: StudioSkill
  versions?: Version[]
  permissions?: Permissions
  prices?: Prices
  history: TestRun[]
  scenarios?: Scenario[]
}
export type ProfileUpdate = { profile: AgentProfile; studio: StudioData }
export const emptyStudio: StudioData = { knowledge: '', memory: '', history: [] }

export function bounded(text: string, limit: number) {
  if (text.length <= limit) return text
  const characters = Array.from(text)
  return characters.length <= limit ? text : characters.slice(0, limit - 1).join('') + '…'
}

export function recentRuns(run: TestRun, history: TestRun[]) {
  const saved = { ...run, output: bounded(run.output, 32000), error: bounded(run.error, 2000) }
  return [saved, ...history.slice(0, 9)]
}
