import { AgentMarkdown } from '../../design-system/replies/AgentMarkdown'
import { taskFiles } from './intake'
import type { SpecKit } from './model'
import { planOverview, taskOverview, taskReview } from './taskReview'

type Props = { draft: SpecKit['revisions'][number]['documents'] }

export function IntakeChecklist({ draft }: Props) {
  return (
    <div className="sf-checklist" role="region" aria-label="Task review">
      <AgentMarkdown text={taskOverview(draft.tasks)} />
    </div>
  )
}

export function IntakePlan({ draft }: Props) {
  const { count, links } = taskReview(draft)
  const missing = links.filter((link) => !link.tasks.length)
  return (
    <>
      <div role="region" aria-label="Plan" className="sf-plan-text">
        <AgentMarkdown text={planOverview(draft.plan, taskFiles(draft.tasks))} />
      </div>
      <h2 className="sf-task-heading">Tasks{count > 0 && <span>{count}</span>}</h2>
      <IntakeChecklist draft={draft} />
      {!!missing.length && <small>No linked task for {missing.map(({ id }) => id).join(', ')}.</small>}
    </>
  )
}

export function RequirementLinks({ draft }: Props) {
  const { links } = taskReview(draft)
  return (
    <>
      {links.map(({ id, text, tasks }) => (
        <p key={id}>
          <strong>{id}</strong> · {tasks.join(', ') || 'No linked task'}
          {text && (
            <>
              <br />
              {text.replace(/`/g, '')}
            </>
          )}
        </p>
      ))}
    </>
  )
}
