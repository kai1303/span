import { Check, Circle, CircleAlert, CircleDot, FileDiff, History, Square } from 'lucide-react'
import { motion } from 'motion/react'
import type { ReactNode, Ref } from 'react'
import { Collapse, Tooltip, useControlMotion } from '../../design-system'
import { useComposerPrompt } from '../../design-system/corner/composerPrompt'
import { useFactoryScope } from './FactoryScope'
import type { Run, Visit } from './model'
import type { Section } from './RunDetail'
import { runSteps } from './progressModel'

export function ProgressTrack({ run }: { run: Run }) {
  const { update } = useControlMotion()
  return (
    <ol className="sf-run-track" aria-label="Task progress">
      {runSteps(run).map(({ name, state }) => {
        const current = state === 'current' || state === 'blocked'
        const Icon =
          state === 'complete'
            ? Check
            : state === 'current'
              ? CircleDot
              : state === 'upcoming'
                ? Circle
                : CircleAlert
        return (
          <li
            key={name}
            data-state={state}
            aria-current={current ? 'step' : undefined}
            aria-label={name + ', ' + state}
          >
            <motion.span key={state} {...update}>
              <Icon aria-hidden />
              {name}
            </motion.span>
          </li>
        )
      })}
    </ol>
  )
}

// Keep run navigation available independently of the scroll position or active worker.
export function RunActions({
  visit,
  section,
  select,
  disabled,
}: {
  visit: Visit
  section?: Section
  select: (tab?: Section) => void
  disabled: boolean
}) {
  const composer = useComposerPrompt()
  const patch =
    visit.run.patch &&
    (visit.index === 1 || visit.index === 4 || (visit.index === 3 && visit.run.stage === 'verifying'))
  return composer.header(
    <>
      {patch && (
        <Tooltip
          variant="quiet"
          aria-label="Full patch"
          hint="Full patch"
          disabled={disabled}
          aria-expanded={section === 'Changes'}
          onClick={() =>
            select(section === 'Changes' ? (visit.index === 4 ? 'Patch summary' : undefined) : 'Changes')
          }
        >
          <FileDiff aria-hidden />
        </Tooltip>
      )}
      <Tooltip
        variant="quiet"
        aria-label="Run history"
        hint="Run history"
        disabled={disabled}
        aria-expanded={section === 'Activity'}
        onClick={() => select(section === 'Activity' ? undefined : 'Activity')}
      >
        <History aria-hidden />
      </Tooltip>
    </>,
  )
}

export function RunDecision({
  run,
  children,
  stop,
  confirmation,
  className = '',
  label,
  containerRef,
}: {
  run: Run
  children?: ReactNode
  stop?: (trigger: HTMLButtonElement) => void
  confirmation?: ReactNode
  className?: string
  label?: string
  containerRef?: Ref<HTMLDivElement>
}) {
  const composer = useComposerPrompt()
  const scope = useFactoryScope()
  const { reveal } = useControlMotion()
  return (
    <>
      {composer.render(
        <Collapse open={!!(children || confirmation)} resize>
          {/* Keep the original trigger mounted for focus restoration while the prompt resizes. */}
          {children && (
            <motion.div
              ref={containerRef}
              role={label ? 'group' : undefined}
              aria-label={label}
              hidden={!!confirmation}
              {...reveal}
              animate={confirmation ? reveal.exit : reveal.animate}
              className={'sf sf-coding sf-run-decision ' + className}
              data-stopped={run.stage === 'failed' || undefined}
              data-ready={run.stage === 'approved' || run.stage === 'review' || undefined}
            >
              {children}
            </motion.div>
          )}
          {confirmation && <motion.div {...reveal}>{confirmation}</motion.div>}
        </Collapse>,
      )}
      {stop &&
        composer.action(
          <Tooltip
            variant="quiet"
            className="sf-stop-run"
            hidden={!!confirmation}
            aria-label="Stop run"
            hint="Stop run"
            disabled={scope?.busy}
            onClick={(e) => stop(e.currentTarget)}
          >
            <Square fill="currentColor" />
          </Tooltip>,
        )}
    </>
  )
}
