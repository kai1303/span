import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { type ReactNode, createContext, useContext, useEffect, useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Button, Modal, MotionButton, Notice, toast } from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import type { RecordItem } from '../../workspace'
import {
  evidenceVersion,
  followupId,
  followupKey,
  recommend,
  type Observation,
  type Plan,
} from './recommendations'
import {
  createdId,
  defaultChoice,
  operation,
  type Operation,
  type Comparison,
  type Choice,
} from './recommendationActions'
import { actionRationale } from './learning'
import { ActionFields } from './ActionFields'
import './recommendation.css'

import type { BriefingModel } from './home/useBriefing'
type Actions = {
  briefing: BriefingModel
  reload: () => Promise<void>
  undo: (id: number, revision: number, syncVersion?: number) => Promise<void>
  revision?: number
  today: string
  now: Date
  items: RecordItem[]
  open: (item: RecordItem) => void
  applyScenario: (
    plan: import('../delivery/simulation').Scenario,
    day: string,
    edges: import('../delivery/simulation').Dependency[],
    revision: number,
    estimate: string,
  ) => Promise<void>
  execute: (
    finding: Observation,
    action: Operation | { kind: 'reject'; plan: string },
    revision: number,
    now: Date,
    choice: Choice,
    signal: AbortSignal,
  ) => Promise<Comparison | undefined>
}
export const RecommendationContext = createContext<Actions | undefined>(undefined)
const copy = {
  date: ['Change date', 'Date updated'],
  assign: ['Assign owner', 'Owner assigned'],
  retire: ['Cancel decision', 'Decision canceled'],
  dismiss: ['Dismiss claim', 'Claim dismissed'],
  calendar: ['Reserve time', 'Time reserved in Span Calendar'],
  register: ['Register risk', 'Risk added to the register'],
  compare: ['Compare entries', 'Comparison complete'],
}

type Props = { finding: Observation; refresh?: () => void }
export function Recommendation({
  finding,
  refresh,
  options,
  tools,
}: Props & {
  options?: ReactNode
  tools?: ReactNode
}) {
  const actions = useContext(RecommendationContext)
  const key = followupKey(finding)
  const [identity, identify] = useState<{ key: string; id: string }>()
  const [why, explain] = useState(false)
  const [review, show] = useState<string>()
  useEffect(() => {
    let canceled = false
    void followupId(key).then((id) => {
      if (!canceled) identify({ key, id })
    })
    return () => {
      canceled = true
    }
  }, [key])
  if (!actions) return null
  const id = identity?.key === key ? identity.id : undefined
  const plan = recommend(finding, actions.today, actions.items)
  const category = 'check' in finding ? finding.check : finding.category
  const rejected =
    !!id && !!actions.briefing.preferences.decisions.get(category + '/' + id.slice(0, 32) + '/' + plan.kind)
  const previous = actions.items.find((r) => r.id === id && r.kind === 'issue')
  const created =
    id && (plan.kind === 'calendar' || plan.kind === 'register')
      ? actions.items.find(
          (r) => r.id === createdId(plan, id) && r.kind === (plan.kind === 'calendar' ? 'meeting' : 'risk'),
        )
      : undefined
  return (
    <div className="recommendation">
      <div>
        <span className="line">
          <TwoToneIcon {...workspaceGlyphs.briefing} size="auto" />
          {created ? copy[plan.kind][1] : rejected ? 'Previously rejected' : 'Suggested action'}
        </span>
        {options}
        {created
          ? [created.title, created.start, created.time, created.status].filter(Boolean).join(' · ')
          : plan.steps}
        {'check' in finding && !created && (
          <>
            <div>
              <Button variant="quiet" aria-expanded={why} onClick={() => explain(!why)}>
                {why ? 'Hide reasoning' : 'Why this action?'}
              </Button>
            </div>
            {why && (
              <small>
                {actionRationale(finding, plan)} This is the only action available for this check.
              </small>
            )}
          </>
        )}
      </div>
      {previous && (
        <Button variant="quiet" onClick={() => actions.open(previous)}>
          Open task <ArrowUpRight />
        </Button>
      )}
      {created ? (
        <Button variant="action" onClick={() => actions.open(created)}>
          Open {created.kind} <ArrowUpRight />
        </Button>
      ) : (
        <Button variant="action" disabled={!id || actions.revision === undefined} onClick={() => show(id)}>
          {rejected ? 'Review again' : 'Review action'}
        </Button>
      )}
      {!created && tools}
      {review === id && id && actions.revision !== undefined && (
        <Review
          key={id}
          {...actions}
          rejected={rejected}
          revision={actions.revision}
          plan={plan}
          finding={finding}
          id={id}
          close={() => show(undefined)}
          refresh={refresh}
        />
      )}
    </div>
  )
}

type ReviewProps = Props &
  Actions & { rejected: boolean; revision: number; id: string; close: () => void; plan: Plan }
function Review({
  rejected,
  revision,
  today,
  now,
  items,
  execute,
  finding,
  plan,
  id,
  close,
  refresh,
}: ReviewProps) {
  const { interactive } = useControlMotion()
  const [initial] = useState(() => ({
    revision,
    today,
    version: evidenceVersion(finding),
    items,
    plan,
    title: finding.title,
  }))
  const [choice, change] = useState(() => defaultChoice(plan, items, now))
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const [result, finish] = useState<Comparison>()
  const check = useRef<AbortController | null>(null)
  const stale =
    initial.revision !== revision || initial.today !== today || evidenceVersion(finding) !== initial.version
  useEffect(() => () => check.current?.abort(), [stale])
  let action: Operation | undefined
  let invalid = ''
  try {
    action = operation(initial.plan, choice, initial.items, now, id)
  } catch (e) {
    invalid = (e as Error).message
  }
  const [label, success] = copy[initial.plan.kind]

  async function decide(reject = false) {
    const decision = reject ? { kind: 'reject' as const, plan: initial.plan.kind } : action
    if (!decision || pending || stale || check.current || result) return
    const controller = new AbortController()
    check.current = controller
    wait(true)
    fail('')
    try {
      const comparison = await execute(finding, decision, revision, now, choice, controller.signal)
      if (comparison) finish(comparison)
      else {
        close()
        refresh?.()
        toast.success(reject ? 'Suggestion rejected. Undo in Action history.' : success)
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        fail((e as Error).message)
        toast.error((e as Error).message)
        refresh?.()
      }
    } finally {
      wait(false)
      check.current = null
    }
  }

  return (
    <Modal
      title={result ? 'Connection comparison' : 'Review action'}
      size="compact"
      busy={pending}
      onClose={close}
      footer={
        result ? (
          <Button variant="action" onClick={close}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="quiet" data-initial disabled={pending} onClick={close}>
              Cancel
            </Button>
            <MotionButton
              variant="primary"
              {...interactive}
              disabled={pending || stale || !action}
              onClick={() => decide()}
            >
              {pending ? 'Applying…' : 'Approve & ' + label.toLowerCase()}
            </MotionButton>
          </>
        )
      }
    >
      <div className="recommendation-review">
        {result ? (
          result.map((row) => (
            <div key={row.id}>
              <strong>{row.title}</strong>
              <div>
                <small>{row.id}</small>
              </div>
              {row.connections.length
                ? row.connections.map((line, i) => <div key={i}>{line}</div>)
                : 'No linked entities'}
            </div>
          ))
        ) : (
          <>
            <div>
              <strong>{initial.title}</strong>
              <div>
                {initial.plan.kind === 'date' && initial.plan.row.kind === 'risk'
                  ? 'Set a new review date while keeping the risk open.'
                  : initial.plan.steps}
              </div>
            </div>
            <ActionFields
              plan={initial.plan}
              items={initial.items}
              today={initial.today}
              choice={choice}
              change={(next) => {
                fail('')
                change(next)
              }}
              disabled={pending || stale}
            />
            {!stale && invalid && <small role="status">{invalid}</small>}
            {!rejected && (
              <div className="line recommendation-feedback">
                <small>Feedback helps rank future suggestions.</small>
                <Button variant="quiet" disabled={pending || stale} onClick={() => decide(true)}>
                  Reject suggestion
                </Button>
              </div>
            )}
          </>
        )}
        {!result && !pending && (stale || error) && (
          <Notice role="alert">
            {stale ? 'This preview is out of date. Close it and review the finding again.' : error}
          </Notice>
        )}
      </div>
    </Modal>
  )
}
