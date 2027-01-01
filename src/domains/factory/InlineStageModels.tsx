import {
  CodeXml,
  FlaskConical,
  GitPullRequest,
  Link2,
  MessagesSquare,
  ScanSearch,
  SlidersHorizontal,
  Unlink,
} from 'lucide-react'
import { Button, Panel, Select } from '../../design-system'
import type { useChatModel } from '../../shell/useChatModel'
import { implementationPhase } from './effort'
import { stages, type AgentRole } from './model'
import { modelName, sameTurn, type StageModel } from './stageModels'

const icons = {
  intake: MessagesSquare,
  coding: CodeXml,
  testing: FlaskConical,
  review: ScanSearch,
  delivery: GitPullRequest,
}
const claudeModels = ['opus', 'sonnet', 'haiku'].map((id) => ({
  value: '@claude/' + id,
  label: 'Claude ' + id.charAt(0).toUpperCase() + id.slice(1),
}))

type Props = {
  models: ReturnType<typeof useChatModel>
  current: (role: AgentRole) => StageModel
  follows: boolean
  update: (role: AgentRole, choice?: StageModel) => void
  guidance: (role: AgentRole) => void
}
export function InlineStageModels({ models, current, follows, update, guidance }: Props) {
  const shared = sameTurn(current('coding'), current('testing'))
  return (
    <Panel aria-label="Stage models">
      <div className="sf-stage-row sf-stage-columns" aria-hidden>
        <span>Stage</span>
        <span>Model</span>
        <span>Effort</span>
      </div>
      {stages.map(({ name, color }) => {
        const role = name.toLowerCase() as AgentRole
        const Icon = icons[role]
        const choice = current(role)
        const linked = role === 'testing' && follows
        const claude = choice.provider === 'claude'
        const implementation = implementationPhase(role)
        const options = models.options
          .filter((o) => !implementation || o.value !== '')
          .map((o) => (o.value ? o : { ...o, label: 'Codex default' }))
        if (!claude && choice.model && !options.some((o) => o.value === choice.model))
          options.push({ value: choice.model, label: modelName(choice.model) })
        if (role === 'review') options.unshift(...claudeModels)
        if (role === 'testing') options.unshift({ value: '@coding', label: 'Same as Coding' })
        else options.push({ value: '@reset', label: 'Reset model' })
        const selected = linked ? '@coding' : claude ? '@claude/' + choice.model : choice.model
        const effort = choice.effort || 'default'
        const reasoning = models.reasoning(choice.model)
        const unsupported =
          !models.loading && effort !== 'auto' && effort !== 'default' && !reasoning.levels.includes(effort)
        function select(model: string) {
          if (model === '@retry') return models.choose(model)
          if (model === '@coding' || model === '@reset') return update(role)
          if (model.startsWith('@claude/')) return update(role, { provider: 'claude', model: model.slice(8) })
          const supported = ['default', 'auto', ...models.reasoning(model).levels]
          update(role, {
            provider: 'codex',
            model,
            effort: claude ? 'auto' : supported.includes(effort) ? effort : 'default',
          })
        }
        return (
          <div className="sf-stage-row sf-stage-choice" key={role}>
            <Button
              variant="quiet"
              className="sf-stage-name"
              data-stage={role}
              aria-label={name + ' settings'}
              onClick={() => guidance(role)}
            >
              <Icon style={{ color }} />
              <span>
                {name}
                {role === 'delivery' && <small>Follow-ups</small>}
              </span>
              <SlidersHorizontal className="sf-stage-adjust" />
            </Button>
            <Select
              label={name + ' model'}
              value={selected}
              options={options}
              onChange={select}
              disabled={models.loading && role !== 'review'}
              triggerIcon={linked ? <Link2 /> : undefined}
            />
            {claude ? (
              <span className="sf-stage-managed">Managed by Claude</span>
            ) : (
              <Select
                label={name + ' effort'}
                value={effort === 'default' ? '' : effort}
                disabled={models.loading}
                triggerLabel={
                  unsupported
                    ? effort.charAt(0).toUpperCase() + effort.slice(1) + ' · unavailable'
                    : effort === 'default'
                      ? 'Default'
                      : undefined
                }
                options={
                  implementation
                    ? reasoning.options
                    : [{ value: 'auto', label: 'Auto' }, ...reasoning.options]
                }
                onChange={(level) =>
                  update(role, { provider: 'codex', model: choice.model, effort: level || 'default' })
                }
              />
            )}
          </div>
        )
      })}
      <div className="sf-turn-mode" role="status">
        {shared ? (
          <>
            <Link2 />
            Coding and Testing share one turn.
          </>
        ) : (
          <>
            <Unlink />
            Testing opens a separate read-only session when needed.
          </>
        )}
      </div>
    </Panel>
  )
}
