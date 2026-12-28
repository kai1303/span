import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { LoaderCircle, Sparkles } from 'lucide-react'
import {
  Anchor,
  Button,
  Modal,
  Notice,
  MotionButton,
  Pill,
  Switcher,
  useControlMotion,
} from '../../design-system'
import type { RecordItem } from '../../workspace'
import { AgentPicker } from './AgentPicker'
import { agentNames, defaultAgent } from './agents'
import { KnowledgeReview } from './KnowledgeReview'
import { AiSources } from './AiSources'
import { AiReview } from './AiReview'
import { AiHistory } from './AiHistory'
import {
  planFor,
  retrySelection,
  suggestedTask,
  type Preview,
  type Proposal,
  type Source,
  type SourceId,
  type SyncRun,
} from './syncReview'
import { useAiSync } from './useAiSync'
import './ai-sync.css'

const tabs = ['Sources', 'Review', 'Knowledge', 'History'] as const
type Tab = (typeof tabs)[number]
type Props = { items: RecordItem[]; save: (item: RecordItem) => Promise<void>; setup: (id: SourceId) => void }
export function AiSync({ open, show, ...props }: Props & { open: boolean; show: (open: boolean) => void }) {
  const sync = useAiSync(open)
  const { data } = sync
  const pending =
    (data?.pending.length ?? 0) + (data?.knowledge?.claims.filter((c) => !c.approved).length ?? 0)
  return (
    <>
      <Button variant="action" onClick={() => show(true)}>
        <Sparkles />
        {data?.stage ? 'Syncing…' : 'AI sync'}
        {!!pending && <Pill tone="accent">{pending}</Pill>}
      </Button>
      {open && <SyncDialog {...props} sync={sync} close={() => show(false)} />}
    </>
  )
}

function SyncDialog({
  items,
  save,
  setup,
  sync,
  close,
}: Props & { sync: ReturnType<typeof useAiSync>; close: () => void }) {
  const { data, pending, error, url } = sync
  const [agent, chooseAgent] = useState(defaultAgent)
  const [view, change] = useState<Tab>()
  const [selected, select] = useState<Source[]>([])
  const [text, include] = useState(false)
  const [calendarDetails, shareCalendar] = useState(false)
  const [notice, report] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Preview>>({})
  const root = useRef<HTMLDivElement>(null)
  const [running, markRunning] = useState(false)
  const [knowledgeFooter, setKnowledgeFooter] = useState<HTMLDivElement | null>(null)
  const panelId = useId()
  const { interactive, update, reduced } = useControlMotion()
  const busy = pending || !!data?.stage
  const plan = data && planFor(data, selected, text, calendarDetails, agent)
  const count = selected.length
  const queue = data?.pending.length ?? 0
  const claims = data?.knowledge?.claims.filter((c) => !c.approved).length ?? 0
  const tab =
    view ??
    (data?.stage === 'Extracting knowledge' || (!data?.stage && claims && !queue)
      ? 'Knowledge'
      : queue && !data?.stage
        ? 'Review'
        : 'Sources')
  const last = data?.history[0]
  const focusTab = () =>
    root.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus({ preventScroll: true })
  useLayoutEffect(() => {
    if (data) focusTab()
  }, [tab, !!data])
  useEffect(() => {
    if (data?.stage === 'Extracting knowledge') return
    if (data?.stage) markRunning(true)
    else if (running && data && !pending && !error) {
      markRunning(false)
      select([])
      include(false)
      shareCalendar(false)
      const issues = data.error || last?.error || last?.sources.some((s) => s.error)
      change(issues ? 'History' : 'Review')
      report(
        issues
          ? ''
          : (last?.added ?? 0) +
              ' new ' +
              (last?.added === 1 ? 'suggestion' : 'suggestions') +
              ' from this run.',
      )
    }
  }, [data, pending, last, running, error])
  function navigate(next: Tab) {
    change(next)
    report('')
  }
  function retry(run: SyncRun) {
    if (!data || busy) return
    const next = retrySelection(run, data.available)
    chooseAgent(run.agent ?? 'codex')
    select(next.selected)
    include(next.gmailText)
    shareCalendar(next.calendarDetails)
    navigate('Sources')
    report(
      next.missing.length
        ? 'Reconnect or resume ' + next.missing.join(', ') + ' to include them.'
        : 'Check the current sources and permissions before running again.',
    )
  }
  async function run() {
    if (!plan) return
    report('')
    if (await sync.start(plan)) {
      markRunning(true)
      focusTab()
    }
  }
  async function resolve(item: Proposal, preview?: Preview) {
    report('')
    change('Review')
    if (await sync.resolve(item.id, preview ? () => save(suggestedTask(item, preview)) : undefined)) {
      setDrafts((previous) => {
        const next = { ...previous }
        delete next[item.id]
        return next
      })
      report(preview ? 'Added to My tasks.' : 'Removed from review.')
    }
    focusTab()
  }
  return (
    <Modal
      title="AI sync"
      headerAction={
        tab === 'Sources' ? (
          <AgentPicker
            label="AI sync agent"
            value={agent}
            disabled={busy}
            choose={(id) => {
              if (agent === id) return
              chooseAgent(id)
              if (count) report('Select the sources to share with ' + agentNames[id] + '.')
              select([])
              include(false)
              shareCalendar(false)
            }}
          />
        ) : undefined
      }
      busy={pending}
      onClose={close}
      footer={
        tab === 'Knowledge' && data?.knowledge ? (
          <div className="knowledge-footer" ref={setKnowledgeFooter} />
        ) : (
          <>
            <span className="ai-total" role="status">
              {tab === 'Sources'
                ? data?.stage && !count
                  ? 'Sync in progress'
                  : count + ' ' + (count === 1 ? 'source' : 'sources') + ' selected'
                : tab === 'Review'
                  ? queue + ' to review'
                  : (data?.history.length ?? 0) + ' recent ' + (data?.history.length === 1 ? 'run' : 'runs')}
            </span>
            {tab === 'Sources' ? (
              <MotionButton
                {...interactive}
                variant="primary"
                disabled={!plan || busy || !!error}
                onClick={run}
              >
                <Sparkles />
                {data?.stage
                  ? 'Syncing…'
                  : pending
                    ? 'Starting…'
                    : text
                      ? 'Continue with Google'
                      : 'Run AI sync'}
              </MotionButton>
            ) : (
              <Button variant="action" disabled={pending} onClick={() => navigate('Sources')}>
                Choose sources
              </Button>
            )}
          </>
        )
      }
    >
      <div ref={root} className="pub-body ai-sync">
        <Switcher
          label="AI sync views"
          fit
          options={tabs}
          panelId={panelId}
          value={tab}
          count={(t) =>
            t === 'Review' ? queue || undefined : t === 'Knowledge' ? claims || undefined : undefined
          }
          onChange={navigate}
        />
        {error && (
          <div role="alert">
            {error}{' '}
            <Button variant="action" onClick={sync.refresh}>
              Refresh
            </Button>
          </div>
        )}
        {data?.error && <div role="alert">{data.error}</div>}
        {data?.stage && (
          <motion.div className="line ai-stage" {...update} key={data.stage} role="status">
            <motion.span
              animate={reduced ? {} : { rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
            >
              <LoaderCircle size={15} />
            </motion.span>
            {data.stage}
            {url && (
              <Anchor href={url} target="_blank" rel="noreferrer">
                Continue with Google ↗
              </Anchor>
            )}
          </motion.div>
        )}
        {notice && <Notice role="status">{notice}</Notice>}
        <motion.div
          id={panelId}
          key={tab}
          {...update}
          role="tabpanel"
          aria-label={tab}
          className="ai-panel"
          tabIndex={0}
        >
          {!data && !error && <span role="status">Checking connections…</span>}
          {data && tab === 'Sources' && (
            <>
              {count > 0 && !busy && !plan && (
                <div role="alert">
                  A connection changed.{' '}
                  <Button
                    variant="action"
                    onClick={() => {
                      select([])
                      include(false)
                      shareCalendar(false)
                    }}
                  >
                    Reset selection
                  </Button>
                </div>
              )}
              <AiSources
                agentName={agentNames[agent]}
                available={data.available}
                selected={selected}
                select={select}
                calendarDetails={calendarDetails}
                shareCalendar={shareCalendar}
                text={text}
                include={include}
                busy={busy}
                setup={(id) => {
                  close()
                  setup(id)
                }}
              />
            </>
          )}
          {data && tab === 'Review' && (
            <AiReview
              suggestions={data.pending}
              items={items}
              drafts={drafts}
              busy={busy}
              resolve={resolve}
              edit={(id, preview) => {
                if (!preview) focusTab()
                setDrafts((previous) => {
                  const next = { ...previous }
                  if (preview) next[id] = preview
                  else delete next[id]
                  return next
                })
              }}
            />
          )}
          {data &&
            tab === 'Knowledge' &&
            (data.knowledge ? (
              <KnowledgeReview
                items={items}
                state={data.knowledge}
                footer={knowledgeFooter}
                refresh={sync.refresh}
                busy={busy}
                change={async (request) => {
                  change('Knowledge')
                  return sync.knowledge(request)
                }}
                extracting={data.stage === 'Extracting knowledge'}
              />
            ) : (
              <div role="alert">Restart the Span API to enable knowledge extraction.</div>
            ))}
          {data && tab === 'History' && <AiHistory runs={data.history} busy={busy} retry={retry} />}
        </motion.div>
      </div>
    </Modal>
  )
}
