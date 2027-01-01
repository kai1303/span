import type { AgentProfile, AgentRole } from './model.ts'
import type { FactoryProfile, ProfileSettings } from './factoryProfiles.ts'
import { implementationModel, implementationPhase } from './effort.ts'

export type StageModel = Pick<AgentProfile, 'model' | 'provider' | 'effort'>
export type StageModels = Partial<Record<AgentRole, StageModel>>

export function stageModel(
  settings: ProfileSettings | undefined,
  name: FactoryProfile,
  role: AgentRole,
  saved?: StageModels,
): StageModel {
  const override = settings?.models?.[name]?.[role]
  if (override) return override
  if (role === 'testing') return stageModel(settings, name, 'coding', saved)
  if (role === 'coding')
    return {
      ...implementationModel,
      effort: name === 'custom' ? (settings?.customEffort ?? 'high') : name === 'fast' ? 'medium' : 'high',
    }
  if (role === 'review') {
    if (name === 'custom' && saved?.review?.provider) return saved.review
    if (name === 'fast') return { provider: 'codex', model: 'gpt-5.6-luna', effort: 'high' }
    return { provider: 'claude', model: name === 'balanced' ? 'sonnet' : 'opus' }
  }
  if (role === 'intake' && name !== 'custom')
    return name === 'quality' ? implementationModel : { model: 'gpt-5.6-luna', effort: 'medium' }
  const agent = saved?.[role]
  return { model: agent?.model ?? '', effort: agent?.effort ?? 'auto' }
}

export function presetModel(name: FactoryProfile, role: AgentRole) {
  return name !== 'custom' || implementationPhase(role)
}

export function updateStage(
  settings: ProfileSettings,
  name: FactoryProfile,
  role: AgentRole,
  choice?: StageModel,
): ProfileSettings {
  const models = { ...settings.models }
  const next = { ...models[name] }
  if (choice) {
    const { model, provider, effort } = choice
    next[role] = { model, provider, effort }
  } else delete next[role]
  if (Object.keys(next).length) models[name] = next
  else delete models[name]
  return { ...settings, models: Object.keys(models).length || settings.models ? models : undefined }
}

export function sameTurn(coding: StageModel, testing: StageModel) {
  return coding.model === testing.model && coding.effort === testing.effort
}

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export function modelName(model: string) {
  if (model === 'gpt-6.3-astra') return 'GPT-6.3-Astra'
  if (model === 'gpt-5.6-luna') return 'GPT-5.6-Luna'
  return model || 'Codex default'
}
export function selectionLabel({ model, effort, provider }: StageModel) {
  if (provider === 'claude') return 'Claude ' + title(model)
  return [
    modelName(model),
    effort && effort !== 'default' && (effort === 'xhigh' ? 'Extra high' : title(effort)),
  ]
    .filter(Boolean)
    .join(' · ')
}
