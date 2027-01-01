import { selectionLabel, stageModel, type StageModels } from './stageModels.ts'
export const names = ['custom', 'fast', 'balanced', 'quality'] as const
export type FactoryProfile = (typeof names)[number]
type Worker = 'auto' | 'local' | 'remote'
export type AppliedProfile = {
  assignments?: Partial<Record<import('./model.ts').AgentRole, import('./routingApproval.ts').Assignment>>
  name: FactoryProfile
  source: 'workspace' | 'repository' | 'task'
  repairs: number
  effort: string
  worker: Worker
}
export type ProfileSettings = {
  routing?: import('./routingApproval.ts').RoutingRule[]
  models?: Partial<Record<FactoryProfile, StageModels>>
  workspace: FactoryProfile
  repositories: Record<string, FactoryProfile>
  workers: Partial<Record<FactoryProfile, Worker>>
  customEffort: 'medium' | 'high'
  customRepairs: number
}
export const defaults: ProfileSettings = {
  workspace: 'custom',
  repositories: {},
  workers: {},
  customEffort: 'high',
  customRepairs: 3,
}
export const labels = {
  custom: 'Custom',
  fast: 'Fast',
  balanced: 'Balanced',
  quality: 'Quality',
  legacy: 'Unprofiled',
}
export const profileOptions = names.map((value) => ({ value, label: labels[value] }))
export const workerLabels = { auto: 'Automatic', local: 'Local', remote: 'Remote worker' }
export function resolveProfile(settings = defaults, path = '', task?: FactoryProfile): AppliedProfile {
  const repo = settings.repositories[path]
  const name = task ?? repo ?? settings.workspace
  return {
    name,
    source: task ? 'task' : repo ? 'repository' : 'workspace',
    effort: stageModel(settings, name, 'coding').effort || 'default',
    repairs: name === 'custom' ? settings.customRepairs : name === 'fast' ? 1 : name === 'balanced' ? 2 : 3,
    worker: settings.workers[name] ?? (name === 'fast' ? 'local' : 'auto'),
  }
}
export function describeProfile(profile: AppliedProfile, models?: StageModels) {
  const { repairs, worker } = profile
  return [
    ...Object.entries(models ?? {}).map(
      ([role, model]) => role[0].toUpperCase() + role.slice(1) + ' · ' + selectionLabel(model),
    ),
    repairs + (repairs === 1 ? ' repair' : ' repairs') + ' · ' + workerLabels[worker],
  ].join('\n')
}
