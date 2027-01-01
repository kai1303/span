import { RunDecision } from './RunDecision'
import { useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, FileText, GitBranch, ListChecks } from 'lucide-react'
import { motion } from 'motion/react'
import { Button, Disclosure, Notice } from '../../design-system'
import { useComposerPrompt } from '../../design-system/corner/composerPrompt'
import { useControlMotion } from '../../design-system/motion'
import { AgentMarkdown } from '../../design-system/replies/AgentMarkdown'
import { checks, designVersion, shortName, ticketLabel, type Run } from './model'
import { taskReview, reviewSummary, tasksReady } from './taskReview'
import { IntakeChecklist } from './IntakeChecklist'
import { useFactoryScope } from './FactoryScope'
import { taskFiles } from './intake'
import type { CornerMode } from '../../design-system/corner'

export function IntakeApproval({ run, mode, disabled }: { run: Run; mode: CornerMode; disabled: boolean }) {
  const scope = useFactoryScope()
  const composer = useComposerPrompt()
  const ref = useRef<HTMLDivElement>(null)
  const kit = run.specKit
  const draft = kit?.revisions.at(-1)?.documents
  if (!scope || !kit || !draft || !tasksReady(draft) || composer.pending) return null
  const current = scope.board?.runs.find((row) => row.id === run.id)
  const stale =
    current?.stage !== 'specReview' ||
    current.specKit?.revisions.length !== kit.revisions.length ||
    current.base !== run.base ||
    current.path !== run.path ||
    current.check !== run.check ||
    current.task !== run.task
  return (
    <RunDecision run={run} className="sf-intake-approval" label="Plan approval" containerRef={ref}>
      <div className="sf-coding-info">
        <strong>{run.github || shortName(run.path)}</strong>
        <small>{checks[run.check]}</small>
        <span role="status">
          {stale
            ? 'Review the latest plan before starting.'
            : composer.hasDraft
              ? 'Send or clear your draft before starting.'
              : reviewSummary(draft, taskFiles(draft.tasks).length)}
        </span>
      </div>
      <div className="line sf-coding-actions">
        <Button
          variant="primary"
          disabled={disabled || stale || composer.hasDraft || scope.busy}
          onClick={async () => {
            const updated = await scope.request('/runs/' + run.id + '/specification', {
              revision: kit.revisions.length,
              action: 'approve',
            })
            const next = updated?.runs.find((row) => row.id === run.id)
            if (next && ref.current) scope.resume(next, mode)
          }}
        >
          Approve &amp; start coding
        </Button>
      </div>
      {scope.error && <Notice role="alert">{scope.error}</Notice>}
    </RunDecision>
  )
}

type Props = {
  run?: Run
  label: string
  notice?: string
  status?: string
  disabled?: boolean
  busy?: boolean
  cancel: () => void
  approve: () => void
}

// A live tool request must also offer an explicit way to decline the call.
export function StartDetails({ run, label, notice, status, disabled, busy, cancel, approve }: Props) {
  const composer = useComposerPrompt()
  const [open, show] = useState<'tasks' | 'design'>()
  const id = useId()
  const { reveal } = useControlMotion()
  const kit = run?.specKit
  const draft = kit?.revisions.at(-1)?.documents
  const count = useMemo(() => draft && taskReview(draft).count, [draft?.spec, draft?.tasks])
  const editing = composer.hasDraft
  const card = (
    <motion.div {...reveal} className="sf sf-start" role="group" aria-label={label}>
      {run && kit && draft && (
        <>
          <div className="sf-start-info">
            <strong>Start Coding and Testing?</strong>
            <div>
              {ticketLabel(run.task)} · {run.title}
            </div>
            <small>
              <GitBranch aria-hidden />
              {run.github || shortName(run.path)} · {run.base.slice(0, 8)} · {checks[run.check]}
            </small>
          </div>
          <div className="line sf-start-links">
            <Button
              variant="quiet"
              aria-expanded={open === 'tasks'}
              aria-controls={id}
              onClick={() => show(open === 'tasks' ? undefined : 'tasks')}
            >
              <ListChecks aria-hidden />
              {count === 1 ? '1 task' : count + ' tasks'}
              <ChevronDown aria-hidden />
            </Button>
            <Button
              variant="quiet"
              aria-expanded={open === 'design'}
              aria-controls={id}
              onClick={() => show(open === 'design' ? undefined : 'design')}
            >
              <FileText aria-hidden />
              Design v{designVersion(kit)}
              <ChevronDown aria-hidden />
            </Button>
          </div>
          <div id={id} hidden={!open} className="sf-start-preview">
            {open === 'tasks' && (
              <div className="sf-results" tabIndex={0}>
                <IntakeChecklist draft={draft} />
              </div>
            )}
            {open === 'design' && (
              <div
                className="sf-evidence sf-results"
                tabIndex={0}
                role="region"
                aria-label="Design and run details"
              >
                <p>
                  Span runs the checks after Coding and sends the results to an independent reviewer.
                  Coding can make up to three automatic repairs.
                </p>
                <AgentMarkdown text={[draft.spec, draft.plan].join('\n\n')} />
                <Disclosure label="Checkout path">
                  <code>{run.path}</code>
                </Disclosure>
              </div>
            )}
          </div>
        </>
      )}
      {notice && <Notice role="alert">{notice}</Notice>}
      {!notice && !draft && !status && <small role="status">Waiting for the current specification…</small>}
      {status ? (
        <small role="status">{status}</small>
      ) : (
        <>
          {draft && (
            <small role="status">
              {editing
                ? 'Send or clear your draft before approving.'
                : 'Coding uses a separate worktree and branch. Publishing needs your approval.'}
            </small>
          )}
          <div className="line sf-start-actions">
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => {
                cancel()
                composer.focus?.()
              }}
            >
              Keep discussing
            </Button>
            <Button variant="primary" disabled={disabled || busy || editing || !draft} onClick={approve}>
              Approve &amp; start
            </Button>
          </div>
        </>
      )}
    </motion.div>
  )
  return composer.render(card)
}
