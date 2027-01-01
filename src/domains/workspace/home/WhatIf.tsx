import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { estimateVersion } from '../../delivery/calibration'
import { useContext, useMemo, useRef, useState } from 'react'
import { RotateCcw, Split } from 'lucide-react'
import {
  Button,
  DatePicker,
  Modal,
  MotionButton,
  MultiSelect,
  Notice,
  Select,
  toast,
} from '../../../design-system/primitives'
import { useControlMotion } from '../../../design-system/motion'
import { moveDay } from '../../../design-system/dates'
import { active } from '../../delivery/policy'
import { baseline, choices, simulate, type Scenario, type Simulation } from '../../delivery/simulation'
import type { RecordItem } from '../../../workspace'
import { visibleKnowledge } from '../knowledgeMap'
import { scenarioEdges } from '../scenarioEvidence'
import { RecommendationContext } from '../Recommendation'
import './what-if.css'

function options(rows: RecordItem[]) {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.title, (counts.get(row.title) ?? 0) + 1)
  return rows.map((r) => ({
    value: r.id,
    label: r.title + (counts.get(r.title) === 1 ? '' : ' · ' + r.id.slice(0, 8)),
  }))
}
type Context = NonNullable<React.ContextType<typeof RecommendationContext>>
export function WhatIf() {
  const context = useContext(RecommendationContext)
  const [open, show] = useState(false)
  const project = useMemo(() => {
    if (!context) return
    const items = visibleKnowledge(context.items)
    const featured = context.briefing.groups[0]?.items.find((s) => s.forecast)?.records[0]
    return featured ?? items.find((r) => r.kind === 'project' && active(r))
  }, [context?.items, context?.briefing.groups])
  if (!context || !project) return null
  return (
    <>
      <Button variant="quiet" onClick={() => show(true)}>
        <Split />
        What if
      </Button>
      {open && <ScenarioDialog actions={context} initial={project} close={() => show(false)} />}
    </>
  )
}

function ScenarioDialog({
  actions,
  initial,
  close,
}: {
  actions: Context
  initial: RecordItem
  close: () => void
}) {
  const { interactive } = useControlMotion()
  const [base] = useState(() => ({
    items: visibleKnowledge(actions.items),
    revision: actions.revision,
    today: actions.today,
    estimate: estimateVersion(actions.briefing.calibration),
  }))
  const { items, today, revision } = base
  const [plan, set] = useState(() => baseline(initial))
  const [review, confirm] = useState(false)
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const lock = useRef(false)
  const { claims, missing, calibration } = actions.briefing
  const edges = useMemo(() => scenarioEdges(items, claims ?? [], today), [items, claims, today])
  const [evidence, capture] = useState('')
  const incomplete = !claims || missing?.includes('graph evidence')
  const stale =
    base.estimate !== estimateVersion(calibration) ||
    revision !== actions.revision ||
    today !== actions.today ||
    (review && evidence !== JSON.stringify(edges))
  const available = useMemo(() => choices(items, plan.project, edges), [items, plan.project, edges])
  const { selected } = available
  const preview = useMemo(() => {
    try {
      return { result: simulate(items, edges, plan, today, calibration) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [items, edges, plan, today, calibration])
  const result = preview.result
  const disabled = !!(pending || stale || incomplete || !result?.edits.length || revision === undefined)
  function change(next: Partial<Scenario>) {
    set({ ...plan, ...next })
    fail('')
  }
  async function apply() {
    if (disabled || lock.current || revision === undefined) return
    if (!review) {
      capture(JSON.stringify(edges))
      confirm(true)
      return
    }
    lock.current = true
    wait(true)
    try {
      await actions.applyScenario(plan, today, edges, revision, base.estimate)
      actions.briefing.refresh()
      close()
      toast.success('Plan updated. Undo in Action history.')
    } catch (e) {
      fail((e as Error).message)
      actions.briefing.refresh()
    } finally {
      wait(false)
      lock.current = false
    }
  }
  const picker = (key: 'defer' | 'include' | 'add' | 'remove', label: string) =>
    available[key].length > 0 && (
      <div className="em-field">
        {label}
        <MultiSelect
          label={label}
          icon={
            <TwoToneIcon
              {...(key === 'defer' || key === 'include' ? workspaceGlyphs.task : workspaceGlyphs.link)}
              size={16}
            />
          }
          value={plan[key]}
          options={options(available[key])}
          onChange={(ids) => change({ [key]: ids })}
        />
      </div>
    )
  const suggested = result?.after.own.finish
  return (
    <Modal
      title={review ? 'Review delivery changes' : 'What if'}
      onClose={close}
      busy={pending}
      contentKey={review ? 'review' : 'edit'}
      headerAction={
        !review && (
          <Button variant="quiet" disabled={pending} onClick={() => change(baseline(selected))}>
            <RotateCcw />
            Reset
          </Button>
        )
      }
      footer={
        <>
          <Button
            variant="quiet"
            data-initial
            disabled={pending}
            onClick={() => (review ? confirm(false) : close())}
          >
            {review ? 'Back' : 'Cancel'}
          </Button>
          <MotionButton variant="primary" {...interactive} disabled={disabled} onClick={apply}>
            {pending ? 'Applying…' : review ? 'Approve & apply' : 'Review changes'}
          </MotionButton>
        </>
      }
    >
      <div className="what-if">
        {review ? (
          <strong>{selected.title}</strong>
        ) : (
          <>
            <div className="wi-fields">
              <div className="em-field">
                Project
                <Select
                  label="Project"
                  value={selected.id}
                  options={options(available.projects)}
                  onChange={(id) => change(baseline(available.projects.find((p) => p.id === id)!))}
                />
              </div>
              <div className="em-field">
                Proposed deadline
                <DatePicker
                  label="Proposed deadline"
                  value={plan.target}
                  required
                  min={[today, selected.start].sort().at(-1)}
                  onChange={(target) => change({ target })}
                />
              </div>
              {picker('defer', 'Defer tasks')}
              {picker('include', 'Plan backlog tasks')}
              {picker('add', 'Add dependencies')}
              {picker('remove', 'Cancel dependencies')}
            </div>
            <div className="line wi-shortcuts">
              <Button
                variant="quiet"
                onClick={() => change({ target: moveDay(plan.target > today ? plan.target : today, 7) })}
              >
                +7 days
              </Button>
              {suggested && suggested > plan.target && (
                <Button variant="quiet" onClick={() => change({ target: suggested })}>
                  Try {suggested}
                </Button>
              )}
            </div>
          </>
        )}
        {!review && result && <Comparison result={result} />}
        {!!result?.edits.length && (
          <div className="wi-changes">
            <strong>
              {review ? 'Apply together' : 'Proposed changes'} · {result.edits.length}
            </strong>
            {result.edits.map((s, i) => (
              <div key={i}>{s}</div>
            ))}
          </div>
        )}
        {review && result && <Comparison result={result} />}
        {review && (
          <small>
            Approval saves these changes in Span. You can undo them together in Action history while the
            records remain unchanged.
          </small>
        )}
        {(error || stale || incomplete || preview.error) && (
          <Notice role="alert">
            {stale
              ? 'Data changed. Close and reopen this simulation.'
              : error ||
                preview.error ||
                (!claims
                  ? 'Checking dependencies…'
                  : 'Graph evidence unavailable. Refresh the briefing before approval.')}
          </Notice>
        )}
      </div>
    </Modal>
  )
}

type Timing = Simulation['after']['own']
const delay = (t: Timing) =>
  t.late === undefined
    ? 'Unknown'
    : t.late
      ? (t.unknown ? 'At least ' : '') + t.late + (t.late === 1 ? ' day late' : ' days late')
      : 'On time'
function advice(after: Simulation['after']) {
  const { driver, gate, target } = after.own
  if (driver && target && gate > target)
    return driver + ' may hold delivery until ' + gate + '. Review the dependency or adjust the target.'
  if (after.measured.stalled)
    return 'No completions in the last week. Check blockers before committing to a date.'
  if (after.measured.needed === undefined)
    return 'There isn’t enough completion history for a finish date. Only known dates constrain the plan.'
  if (after.measured.needed > 90)
    return 'The current workload would take more than 90 days. The sample is too short for a precise date.'
  if (after.gap)
    return (
      'At this pace, ' +
      after.gap +
      (after.gap === 1 ? ' task may' : ' tasks may') +
      ' remain at the deadline. Review scope or capacity.'
    )
  if (!target) return 'Set a deadline to check whether the scope fits.'
  if (after.own.unknown) return 'Some upstream dates are uncertain. Confirm them before committing.'
  return 'The proposed scope fits the measured pace.'
}

function Comparison({ result }: { result: Simulation }) {
  const { before, after, affected, shifted } = result
  const { basis } = after.measured
  const { finish, target } = after.own
  return (
    <div className="wi-preview" role="status">
      <div className="wi-grid">
        <small>Delivery</small>
        <small>Current</small>
        <small>Proposed</small>
        <span>Deadline</span>
        <span>{before.own.target || 'Unset'}</span>
        <span>{target || 'Unset'}</span>
        <span>Open tasks</span>
        <span>{before.measured.basis.remaining}</span>
        <span>{basis.remaining}</span>
        <span>Finish estimate</span>
        <span>{before.own.finish || 'Unknown'}</span>
        <span>{finish || 'Unknown'}</span>
        {(before.own.historicalRange || after.own.historicalRange) && (
          <>
            <span>Historical range</span>
            {[before, after].map(({ own }, i) => (
              <span key={i}>
                {own.historicalRange ? (
                  <>
                    {own.historicalRange.earliest}
                    <br />
                    to {own.historicalRange.latest}
                  </>
                ) : (
                  'Unavailable'
                )}
              </span>
            ))}
          </>
        )}
        <span>Tasks over capacity</span>
        <span>{before.gap ?? 'Unknown'}</span>
        <span>{after.gap ?? 'Unknown'}</span>
        <span>Schedule</span>
        <span>{delay(before.own)}</span>
        <span>{delay(after.own)}</span>
      </div>
      <div className="wi-advice">
        <TwoToneIcon {...workspaceGlyphs.briefing} size="auto" />
        <div>{advice(after)}</div>
      </div>
      <small>
        {(before.own.historicalRange || after.own.historicalRange) &&
          'Ranges use past forecast errors and hold upstream estimates fixed. '}
        {!!after.measured.adjustment &&
          'Adjusted by ' + after.measured.adjustment + ' days from prior deliveries. '}
        {basis.priorWeek + basis.recentWeek} tasks finished in 14 full days. Assumes similar tasks, parallel
        work and same-day handoffs. Upstream dates use the later of deadline and estimate.
      </small>
      {shifted.length > 0 && (
        <p>
          Deadline alone changes which tasks count toward scope · {shifted.map((r) => r.title).join(', ')}.
          Their dates stay unchanged.
        </p>
      )}
      {(before.upstream.length > 0 || after.upstream.length > 0) && (
        <div>
          <strong>Upstream</strong>
          {after.upstream.map((p) => (
            <div key={p.id}>
              {p.title} · {p.ready || 'No date available'}
              {p.fromGraph && ' · Approved knowledge'}
            </div>
          ))}
          {before.upstream
            .filter((p) => !after.upstream.some((a) => a.id === p.id))
            .map((p) => (
              <div key={p.id}>{p.title} · Removed</div>
            ))}
        </div>
      )}
      {!!affected.length && (
        <div>
          <strong>Downstream · {affected.length}</strong>
          {affected.map((p) => (
            <div className="wi-path" key={p.id}>
              <span>
                {p.title} <small>· {p.after.target || 'No deadline'}</small>
              </span>
              <span>
                {delay(p.before)} → {delay(p.after)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
