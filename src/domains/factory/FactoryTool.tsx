import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { Anchor, Button, Disclosure } from '../../design-system'
import type { AgentResponse } from '../../design-system/replies/response'
import { AgentMarkdown } from '../../design-system/replies/AgentMarkdown'
import { endpoint, example } from '../workspace/repository'
import { checkoutLabel } from './intake'
import { useFactoryScope } from './FactoryScope'
import { checks, designVersion, ticketLabel } from './model'
import { StartDetails } from './StartDetails'
import { tasksReady } from './taskReview'

const actions = {
  generate: ['factory_generate_spec', 'Generate spec'],
  revise: ['factory_revise_spec', 'Request revised spec'],
  tasks: ['factory_generate_tasks', 'Generate tasks'],
  approve: ['factory_start_coding', 'Approve & start'],
} as const

const review = z.strictObject({
  token: z.uuid(),
  workspace: z.enum(['ic', 'personal']),
  details: z.strictObject({
    action: z.enum(['generate', 'revise', 'tasks', 'approve']),
    title: z.string(),
    task: z.string(),
    path: z.string(),
    notes: z.string(),
    designAgreed: z.boolean().optional(),
    check: z.enum(['patch', 'node', 'npm', 'auto']),
    session: z.uuid().optional(),
    revision: z.number().int().positive().optional(),
    base: z.string().optional(),
  }),
})

export function FactoryTool({ response, pending }: { response: AgentResponse; pending: boolean }) {
  const scope = useFactoryScope()
  const session = response.factorySession
  const completed = response.tools.filter(
    (tool) => tool.name.startsWith('factory_') && tool.outcome === 'success',
  ).length
  const refreshed = useRef(0)
  useEffect(() => {
    if (scope && session && completed && refreshed.current !== completed) {
      refreshed.current = completed
      void scope.request()
    }
  }, [scope, session, completed])
  if (example) return null
  if (!scope) return <Anchor href="#/factory">Return to Software factory</Anchor>
  if (pending && response.factoryReview) {
    const result = review.safeParse(response.factoryReview)
    if (!result.success || result.data.workspace !== endpoint.split('/').at(-1)) return null
    const data = result.data
    if (!response.tools.some((t) => t.status === 'running' && t.name === actions[data.details.action][0]))
      return null
    return <Decision key={data.token} {...data} />
  }
  // Completed tools belong to the transcript. Only a live decision needs a chat action.
  return null
}

function Decision({ token, details: d }: z.infer<typeof review>) {
  const scope = useFactoryScope()
  const [status, setStatus] = useState('')
  const run = scope?.board?.runs.find((r) => r.id === d.session)
  const draft = d.revision && run?.specKit?.revisions[d.revision - 1]?.documents
  const approving = d.action === 'approve'
  const stale =
    approving &&
    !!run &&
    (run.stage !== 'specReview' ||
      run.base !== d.base ||
      run.path !== d.path ||
      run.task !== d.task ||
      run.check !== d.check ||
      run.specKit?.revisions.length !== d.revision ||
      !draft ||
      !tasksReady(draft))
  async function decide(approve: boolean) {
    if (status) return
    setStatus(approve ? 'Submitting…' : 'Declining…')
    try {
      const result = await fetch(endpoint + '/factory/tool-decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, approve }),
      })
      if (result.status === 409) return setStatus('Review expired. Ask again to refresh.')
      if (!result.ok) throw Error()
      setStatus(approve ? 'Submitted' : 'Declined')
    } catch {
      setStatus('Decision unconfirmed. Check the session before trying again.')
    }
  }
  if (approving) {
    return (
      <StartDetails
        label="Confirm factory action"
        run={stale ? undefined : run}
        notice={stale ? 'This draft changed. Review the latest task list before starting.' : undefined}
        status={status}
        disabled={stale || !draft}
        cancel={() => void decide(false)}
        approve={() => void decide(true)}
      />
    )
  }
  return (
    <div className="sf sf-intake">
      <strong>
        {ticketLabel(d.task)} · {d.title}
      </strong>
      <div className="sf-input">
        <span>{checkoutLabel(d.path)}</span>
        <span>
          {checks[d.check]}
          {d.base && ' · ' + d.base.slice(0, 8)}
        </span>
      </div>
      {d.notes && <div>{d.notes}</div>}
      {d.action === 'generate' && (
        <small>
          {d.designAgreed
            ? 'Prepare the agreed design and tasks for review. Coding and Testing will wait.'
            : 'Save the design for discussion. Tasks and coding will wait.'}
        </small>
      )}
      {d.action === 'tasks' && (
        <small>
          Prepare tasks and check coverage for this design. Coding and Testing will wait for your approval.
        </small>
      )}
      {d.action === 'revise' && draft && draft.tasks && (
        <small>Revising the design will set the current checklist aside.</small>
      )}
      {d.revision &&
        (draft ? (
          <Disclosure
            label={
              'Review specification · v' +
              (run?.specKit ? designVersion(run.specKit, d.revision) : d.revision)
            }
          >
            <div className="sf-evidence sf-results" tabIndex={0}>
              <AgentMarkdown
                text={[draft.spec, draft.plan, draft.tasks, draft.analysis, draft.questions]
                  .filter(Boolean)
                  .join('\n\n')}
              />
            </div>
          </Disclosure>
        ) : (
          <small>Waiting for the current specification…</small>
        ))}
      {status ? (
        <small role="status">{status}</small>
      ) : (
        <div className="line sf-decision" role="group" aria-label="Confirm factory action">
          <Button variant="quiet" onClick={() => void decide(false)}>
            Decline
          </Button>
          <Button
            variant="primary"
            disabled={d.action !== 'generate' && !draft}
            onClick={() => void decide(true)}
          >
            {d.action === 'generate' && d.path.startsWith('github:')
              ? d.designAgreed
                ? 'Clone and prepare tasks'
                : 'Clone and generate spec'
              : actions[d.action][1]}
          </Button>
        </div>
      )}
    </div>
  )
}
