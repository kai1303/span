import { useContext, useMemo, useRef, useState } from 'react'
import {
  CircleCheck,
  CirclePlus,
  CircleX,
  GitCompare,
  History,
  ListFilter,
  Pencil,
  Trash2,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { motion } from 'motion/react'
import {
  Anchor,
  Button,
  EmptyState,
  Modal,
  MotionButton,
  Notice,
  Panel,
  Select,
  toast,
} from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import { ListSearch } from '../../collections/Toolbar'
import '../../collections/collection.css'
import { useView } from '../../design-system/Views'
import { actionLog, describe, logFields, type LogEntry } from './actionLog'
import { useActionLog } from './useActionLog'
import { RecommendationContext } from './Recommendation'
import type { Outcome } from './actionOutcomes'
import './action-history.css'

const pageSize = 100
const actionIcons: Record<LogEntry['operation'], [LucideIcon, string]> = {
  Created: [CirclePlus, 'var(--positive)'],
  Updated: [Pencil, 'var(--priority-low)'],
  Deleted: [Trash2, 'var(--negative)'],
  Approved: [CircleCheck, 'var(--positive)'],
  Rejected: [CircleX, 'var(--negative)'],
  Dismissed: [X, 'var(--muted)'],
  Compared: [GitCompare, 'var(--accent-icon)'],
  Undone: [Undo2, 'var(--priority-high)'],
}

function ActionIcon({ operation, labelled = false }: Pick<LogEntry, 'operation'> & { labelled?: boolean }) {
  const [Icon, color] = actionIcons[operation]
  return (
    <Icon
      className="log-icon"
      style={{ color }}
      role={labelled ? 'img' : undefined}
      aria-label={labelled ? operation : undefined}
      aria-hidden={!labelled}
    />
  )
}

const day = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const time = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function ActionHistoryLinks({ children }: { children?: React.ReactNode }) {
  const context = useContext(RecommendationContext)
  if (!context || context.revision === undefined) return null
  return (
    <div className="line action-summary">
      {children}
      <Anchor className="quiet end" href="#/action-history">
        <History /> Action history
      </Anchor>
    </div>
  )
}

export function ActionHistoryPage() {
  const context = useContext(RecommendationContext)
  const [pending, wait] = useState(false)
  const [evidence, expand] = useState<string>()
  const [error, fail] = useState('')
  const [review, select] = useState<{ action: Outcome; revision: number }>()
  const locked = useRef(false)
  const { interactive, update } = useControlMotion()
  const log = useActionLog(context?.revision, context?.reload)
  const entries = useMemo(
    () => actionLog(context?.items ?? [], log.entries, context?.briefing.actions ?? []),
    [context?.items, log.entries, context?.briefing.actions],
  )
  const [query, setQuery] = useState('')
  const [operation, setOperation] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const { fields, filter } = useMemo(() => logFields(context?.items ?? []), [context?.items])
  const matches = useMemo(() => filter(entries, query, operation), [entries, filter, query, operation])
  const view = useView(matches, fields, { choices: entries, renderLimit: limit })
  const timeline = !view.display.group && (!view.display.order || view.display.order === 'Date')
  const operations = [...new Set(entries.map((e) => e.operation))].sort()
  const clear = () => {
    setQuery('')
    setOperation('')
    view.reset()
  }
  if (!context || context.revision === undefined) return null
  const { briefing, revision, undo } = context
  const { checks } = briefing
  const stale =
    review &&
    (review.revision !== revision ||
      (review.action.receipt.field === 'claim' && review.action.syncVersion !== checks?.syncVersion))
  const close = () => {
    fail('')
    select(undefined)
  }
  async function confirm() {
    if (!review || stale || locked.current) return
    locked.current = true
    wait(true)
    fail('')
    try {
      const { action, revision } = review
      await undo(action.receipt.id, revision, action.syncVersion)
      select(undefined)
      briefing.refresh()
      toast.success('Action undone')
    } catch (e) {
      fail((e as Error).message)
      briefing.refresh()
    } finally {
      locked.current = false
      wait(false)
    }
  }
  return (
    <Panel className="action-history" aria-label="Action history">
      <h1>Action history</h1>
      <div className="line cr-tools" onFocusCapture={log.searchAll} onClickCapture={log.searchAll}>
        <ListSearch {...{ query, setQuery }} />
        <Select
          className="cr-filter"
          label="Filter action"
          value={operation}
          options={[
            { value: '', label: 'All actions', icon: <ListFilter aria-hidden /> },
            ...operations.map((value) => ({ value, label: value, icon: <ActionIcon operation={value} /> })),
          ]}
          onChange={setOperation}
        />
        {view.tools}
        <small aria-live="polite">
          {view.rows.length} of {entries.length}
          {log.more ? '+' : ''}
        </small>
      </div>
      {log.error && <Notice role="alert">{log.error}</Notice>}
      {checks?.unavailable && <Notice role="alert">Knowledge actions are unavailable.</Notice>}
      {!log.loading && !log.error && checks && !checks.unavailable && !entries.length && !log.more && (
        <EmptyState>
          <strong>No actions yet</strong>
          <span>Record changes and decisions on suggestions will appear here.</span>
        </EmptyState>
      )}
      {view.wrap(
        <>
          {!log.loading && !log.error && entries.length > 0 && !view.rows.length && (
            <EmptyState>
              <strong>No matching actions</strong>
              <Button variant="quiet" onClick={clear}>
                Clear filters
              </Button>
            </EmptyState>
          )}
          {view.grouped((rows) =>
            rows.map(({ key, at, title, description, operation, row, action }, i) => {
              const finding = action && checks?.matches.get(action.receipt.key)
              const date = day.format(at)
              const summary = (
                <>
                  <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>
                    {time.format(at)}
                  </time>
                  <span className="log-details">
                    <ActionIcon operation={operation} labelled />
                    <strong>{title}</strong>
                    <small>
                      {!timeline && view.display.group !== 'Date' && date + ' · '}
                      {description}
                    </small>
                  </span>
                </>
              )
              return (
                <motion.article {...update} key={key}>
                  {timeline && (!i || day.format(rows[i - 1].at) !== date) && <h2>{date}</h2>}
                  <div className="log-item">
                    {row ? (
                      <Button className="log-row" onClick={() => context.open(row)}>
                        {summary}
                      </Button>
                    ) : (
                      <div className="log-row">{summary}</div>
                    )}
                    <div className="line log-tools">
                      {finding && (
                        <Button
                          variant="quiet"
                          aria-expanded={evidence === key}
                          onClick={() => expand(evidence === key ? undefined : key)}
                        >
                          {evidence === key ? 'Hide evidence' : 'View evidence'}
                        </Button>
                      )}
                      {action?.canUndo && (
                        <Button variant="quiet" onClick={() => select({ action, revision })}>
                          <Undo2 /> Undo
                        </Button>
                      )}
                    </div>
                  </div>
                  {finding && evidence === key && (
                    <div className="log-evidence">
                      {finding.detail}
                      {finding.claims.slice(0, 3).map((c) => (
                        <p key={c.id}>
                          {c.title} · “{c.quote}”
                        </p>
                      ))}
                    </div>
                  )}
                </motion.article>
              )
            }),
          )}
          {log.loading && <small role="status">Loading actions…</small>}
          {view.rows.length > limit ? (
            <Button variant="quiet" onClick={() => setLimit(limit + pageSize)}>
              Show more actions
            </Button>
          ) : (
            log.more &&
            !log.loading && (
              <Button
                variant="quiet"
                onClick={() => {
                  setLimit(limit + pageSize)
                  log.loadMore()
                }}
              >
                Load older actions
              </Button>
            )
          )}
        </>,
      )}
      {review && (
        <Modal
          title="Undo action"
          size="compact"
          busy={pending}
          onClose={close}
          footer={
            <>
              <Button variant="quiet" disabled={pending} data-initial onClick={close}>
                Cancel
              </Button>
              <MotionButton
                {...interactive}
                variant="primary"
                disabled={pending || !!stale}
                onClick={confirm}
              >
                {pending ? 'Undoing…' : 'Confirm undo'}
              </MotionButton>
            </>
          }
        >
          <div className="action-history">
            <strong>{review.action.title}</strong>
            <div>{describe(review.action, true)}</div>
            <small>Span checks the saved version again before undoing this action.</small>
            {(stale || error) && (
              <Notice role="alert">
                {stale ? 'The workspace changed. Review the action again.' : error}
              </Notice>
            )}
          </div>
        </Modal>
      )}
    </Panel>
  )
}
