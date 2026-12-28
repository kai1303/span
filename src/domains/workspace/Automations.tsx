import { useState } from 'react'
import { motion } from 'motion/react'
import {
  ArrowUpRight,
  CalendarClock,
  ChartNoAxesCombined,
  ChevronRight,
  CircleAlert,
  CornerDownRight,
  FileText,
  LayoutTemplate,
  X,
  Play,
  Plus,
  RefreshCw,
  Sunrise,
  Trash2,
} from 'lucide-react'
import {
  Anchor,
  Button,
  Collapse,
  ConfirmDialog,
  Tooltip,
  Modal,
  MotionButton,
  Pill,
  useControlMotion,
} from '../../design-system'
import { defaultAgent, agentNames } from './agents'
import { AgentIcon } from './AgentPicker'
import { IntegrationLogo } from './IntegrationLogo'
import { sources } from './syncReview'
import {
  draftAutomation,
  describe,
  type Automation,
  type Config,
  templates,
  type Template,
} from './automation'
import { AutomationEditor } from './AutomationEditor'
import { useAutomations } from './useAutomations'
import './automations.css'

const icons = [Sunrise, CalendarClock, CircleAlert, CornerDownRight, ChartNoAxesCombined]
const stamp = (at: number) =>
  new Date(at * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
type Dialog =
  | { type: 'edit'; initial: Config; id?: string }
  | { type: 'delete' | 'run' | 'report'; rule: Automation }

export function useAutomationBoard(syncOpen: boolean, enabled: boolean) {
  const [dialog, show] = useState<Dialog>()
  const api = useAutomations(!!dialog || syncOpen, enabled)
  const { data, change, reset } = api
  const open = (next?: Dialog) => {
    reset()
    show(next)
  }
  const create = (template?: Template) =>
    open({ type: 'edit', initial: draftAutomation(defaultAgent(), data?.available ?? [], template) })
  const edit = (rule: Automation) => open({ type: 'edit', id: rule.id, initial: rule.config })
  async function submit(method: 'POST' | 'DELETE' | 'PUT', path: string, config?: Config) {
    if (await change(method, path, config)) open()
  }
  return { ...api, dialog, open, edit, create, submit }
}
type Board = ReturnType<typeof useAutomationBoard>
export function Automations({
  review,
  board,
  selected,
  clear,
}: {
  review: () => void
  board: Board
  selected: string
  clear: () => void
}) {
  const { data, busy, pending, refresh, error, dialog, open, edit, create, submit } = board
  const { reveal, interactive, interactiveRow, update } = useControlMotion()
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const locked = pending || busy
  const rule = dialog && dialog.type !== 'edit' ? dialog.rule : undefined
  return (
    <motion.div {...reveal} className="auto-page" role="group" aria-label="Automations">
      <div className="line auto-heading">
        <h2>Automations</h2>
        {selected && (
          <Button variant="pill" onClick={clear} aria-label={'Clear ' + selected + ' filter'}>
            {selected}
            <X />
          </Button>
        )}
        {!!data?.pending && (
          <Button variant="action" disabled={locked} onClick={review}>
            Review suggestions <Pill tone="accent">{data.pending}</Pill>
          </Button>
        )}
        <Tooltip
          className="end"
          variant="icon"
          aria-label="Refresh automations"
          hint="Refresh automations"
          onClick={refresh}
          disabled={pending}
        >
          <RefreshCw />
        </Tooltip>
        <Button
          variant="action"
          disabled={!data}
          aria-expanded={templatesOpen}
          aria-controls="auto-templates"
          onClick={() => setTemplatesOpen(!templatesOpen)}
        >
          <LayoutTemplate /> Templates
        </Button>
        <MotionButton {...interactive} variant="primary" onClick={() => create()} disabled={!data || locked}>
          <Plus />
          New automation
        </MotionButton>
      </div>
      {error && !dialog && (
        <div className="ai-warning" role="alert">
          {error}
        </div>
      )}
      {!data && !error && <small role="status">Loading automations…</small>}
      {data && (
        <>
          {!data.rules.length && !templatesOpen && <small>Start with a template or create a schedule.</small>}
          {busy && (
            <motion.div {...update} role="status" className="auto-progress">
              {data.stage || 'Finishing run'}…
            </motion.div>
          )}
          {!!data.rules.length && (
            <div className="auto-list">
              {data.rules
                .filter((r) => !selected || (r.config.briefing ? 'Briefing' : 'Review') === selected)
                .map((r) => {
                  const c = r.config
                  const running = data.active === r.id
                  return (
                    <motion.article key={r.id} {...update} className="auto-item">
                      <div className="line auto-heading">
                        <MotionButton
                          {...interactiveRow}
                          className="auto-name"
                          onClick={() => edit(r)}
                          disabled={locked}
                        >
                          <AgentIcon id={c.agent} />
                          <strong>{c.name}</strong>
                          <ChevronRight />
                        </MotionButton>
                        <Pill tone={running ? 'accent' : c.enabled ? 'positive' : 'neutral'}>
                          {running ? 'Running' : c.enabled ? 'Active' : 'Paused'}
                        </Pill>
                        <Button
                          variant="action"
                          className="end"
                          onClick={() => open({ type: 'run', rule: r })}
                          disabled={locked}
                        >
                          <Play />
                          Run now
                        </Button>
                        <Button
                          variant="quiet"
                          disabled={locked}
                          onClick={() =>
                            c.enabled ? submit('PUT', '/' + r.id, { ...c, enabled: false }) : edit(r)
                          }
                        >
                          {c.enabled ? 'Pause' : 'Edit'}
                        </Button>
                        <Button
                          variant="icon"
                          aria-label={'Delete ' + c.name}
                          disabled={locked}
                          onClick={() => open({ type: 'delete', rule: r })}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                      <div className="line auto-meta">
                        {c.sources.map((s) => (
                          <IntegrationLogo key={s.id} id={s.id} />
                        ))}
                        <small>
                          {agentNames[c.agent]} · {describe(c)} · {c.briefing ? 'Briefing' : 'Review'}
                        </small>
                        {c.enabled && <small>{r.next ? 'Next ' + stamp(r.next) : 'Watching Calendar'}</small>}
                        {r.last && !running && (
                          <Button
                            variant="quiet"
                            className="end auto-report"
                            onClick={() => open({ type: 'report', rule: r })}
                          >
                            <FileText />
                            {r.last.error ? 'Check run' : 'View results'} · {stamp(r.last.at)}
                          </Button>
                        )}
                      </div>
                      {r.last?.error && !running && <div className="ai-warning">{r.last.error}</div>}
                    </motion.article>
                  )
                })}
            </div>
          )}
          <Collapse open={templatesOpen} id="auto-templates">
            <div className="line auto-caption">
              <strong>Start from a template</strong>
              <small className="end">Local time · UTC{data.offset}</small>
            </div>
            <div className="auto-templates">
              {templates.map((template, i) => {
                const Icon = icons[i]
                if (
                  !data.rules.length &&
                  selected &&
                  (template.briefing ? 'Briefing' : 'Review') !== selected
                )
                  return null
                return (
                  <MotionButton
                    {...interactiveRow}
                    className="auto-template"
                    key={template.name}
                    onClick={() => create(template)}
                    disabled={locked}
                    aria-haspopup="dialog"
                  >
                    <span className="auto-icon">
                      <Icon />
                    </span>
                    <span>
                      <strong>{template.name}</strong>
                      <small>{describe({ ...template, weekday: 4 })}</small>
                    </span>
                    <span className="line end">
                      {template.suggested.length ? (
                        template.suggested.map((id) => <IntegrationLogo id={id} key={id} />)
                      ) : (
                        <small>Connected apps</small>
                      )}
                      <ChevronRight />
                    </span>
                  </MotionButton>
                )
              })}
            </div>
            <small>
              Schedules run while the local API is online. Templates start paused and use only sources you
              confirm.
            </small>
          </Collapse>
          {dialog?.type === 'edit' && (
            <AutomationEditor
              initial={dialog.initial}
              existing={!!dialog.id}
              offset={data.offset}
              available={data.available}
              busy={pending}
              error={error}
              close={() => open()}
              save={(c) => submit(dialog.id ? 'PUT' : 'POST', dialog.id ? '/' + dialog.id : '', c)}
            />
          )}
          {rule && dialog?.type === 'delete' && (
            <ConfirmDialog
              title="Delete automation?"
              action="Delete automation"
              error={error}
              pending={pending}
              onCancel={() => open()}
              onConfirm={() => submit('DELETE', '/' + rule.id)}
            >
              This removes “{rule.config.name}” and its latest report. Existing tasks and review suggestions
              stay in Span.
            </ConfirmDialog>
          )}
          {rule && dialog?.type === 'run' && (
            <Modal
              title="Run automation"
              size="compact"
              onClose={() => open()}
              busy={pending}
              footer={
                <>
                  <Button variant="quiet" disabled={pending} onClick={() => open()}>
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    disabled={locked}
                    onClick={() => submit('POST', '/' + rule.id + '/runs')}
                  >
                    {pending ? 'Starting…' : 'Run once'}
                  </Button>
                </>
              }
            >
              <div className="pub-body auto-detail">
                <strong>{rule.config.name}</strong>
                <div>{rule.config.instructions}</div>
                <small>
                  Share these sources with {agentNames[rule.config.agent]} once. The schedule stays unchanged.
                  This may use plan quota.
                </small>
                {rule.config.sources.map((s) => (
                  <div key={s.id} className="line">
                    <IntegrationLogo id={s.id} />
                    {sources[s.id].name} · {s.scope}
                  </div>
                ))}
                {rule.config.frequency === 'meeting' && (
                  <small>A manual run checks the next six eligible events.</small>
                )}
                {rule.config.calendarDetails && (
                  <div className="ai-warning">Includes Calendar description excerpts.</div>
                )}
                {error && (
                  <div role="alert" className="ai-warning">
                    {error}
                  </div>
                )}
              </div>
            </Modal>
          )}
          {rule?.last && dialog?.type === 'report' && (
            <Modal title={rule.config.name} onClose={() => open()}>
              <div className="pub-body auto-detail">
                <small>
                  {stamp(rule.last.at)} · {rule.last.added} added to AI sync review
                </small>
                {rule.last.error && <div className="ai-warning">{rule.last.error}</div>}
                {!rule.last.error && !rule.last.items.length && <div>No new findings.</div>}
                {rule.last.items.map((item, i) => (
                  <article className="pub-preview auto-finding" key={i}>
                    <div>
                      <Pill tone="accent">{item.kind}</Pill> <strong>{item.title}</strong>
                    </div>
                    <div>{item.detail}</div>
                    {item.evidence.map((e, n) => (
                      <small key={n}>
                        {sources[e.app].name} ·{' '}
                        {e.url ? (
                          <Anchor href={e.url} target="_blank" rel="noreferrer">
                            {e.title}
                            <ArrowUpRight />
                          </Anchor>
                        ) : (
                          e.title
                        )}
                      </small>
                    ))}
                  </article>
                ))}
              </div>
            </Modal>
          )}
        </>
      )}
    </motion.div>
  )
}
