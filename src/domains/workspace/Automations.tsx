import { LoadingIndicator } from '../../design-system/primitives'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { motion } from 'motion/react'
import { ChevronRight, FileText, LayoutTemplate, X, Play, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
import { example } from './repository'
import { revise, startHistory, type WorkflowHistory, type DraftChange } from './workflowHistory'
import { BranchNote } from './WorkflowSteps'
import { useAutomations } from './useAutomations'
import './automations.css'

const icons = [
  workspaceGlyphs.away,
  workspaceGlyphs.calendar,
  workspaceGlyphs.risks,
  workspaceGlyphs.recurring,
  workspaceGlyphs.teamInsights,
]
export const stamp = (at: number) =>
  new Date(at * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
type Dialog =
  | { type: 'edit'; initial: Config; id?: string; history?: WorkflowHistory }
  | { type: 'inspect'; id?: string }
  | { type: 'delete' | 'run'; rule: Automation }

export function useAutomationBoard(syncOpen: boolean, enabled: boolean) {
  const [dialog, show] = useState<Dialog>()
  const focused = dialog?.type === 'edit' || dialog?.type === 'inspect'
  const api = useAutomations((!!dialog && dialog.type !== 'inspect') || syncOpen, enabled)
  const { data, change, reset } = api
  const open = (next?: Dialog) => {
    reset()
    show(next)
  }
  const create = (template?: Template) =>
    open({
      type: 'edit',
      initial: draftAutomation(example ? 'codex' : defaultAgent(), data?.available ?? [], template),
    })
  const edit = (rule: Automation) => open({ type: 'edit', id: rule.id, initial: rule.config })
  async function submit(method: 'POST' | 'DELETE' | 'PUT', path: string, config?: Config) {
    if (await change(method, path, config)) open()
  }
  const setDraft = (change: DraftChange, group?: symbol) =>
    show((prev) =>
      prev?.type === 'edit'
        ? { ...prev, history: revise(prev.history ?? startHistory(prev.initial), change, group) }
        : prev,
    )
  return { ...api, dialog, open, edit, create, submit, setDraft, focused }
}
export type Board = ReturnType<typeof useAutomationBoard>
export function Automations({
  review,
  board,
  selected,
  clear,
  builder = false,
}: {
  builder?: boolean
  review: () => void
  board: Board
  selected: string
  clear: () => void
}) {
  const { data, busy, pending, refresh, error, dialog, open, edit, create, submit } = board
  const { reveal, interactive, interactiveRow, update } = useControlMotion()
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const locked = pending || busy
  if (board.focused) return null
  const rule = dialog && 'rule' in dialog ? dialog.rule : undefined
  const decision = rule?.approval && '/' + rule.id + '/approvals/' + rule.approval.id
  return (
    <motion.div {...reveal} className="auto-page" role="group" aria-label="Automations">
      <div className="line auto-heading">
        <h2>Automations</h2>
        {!builder && (
          <Anchor className="quiet" href="#/workflow-builder">
            Workflow Builder
          </Anchor>
        )}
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
      {!data && !error && <LoadingIndicator block label="Loading automations" />}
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
                        <Pill
                          tone={
                            r.approval ? 'warning' : running ? 'accent' : c.enabled ? 'positive' : 'neutral'
                          }
                        >
                          {r.approval
                            ? 'Needs approval'
                            : running
                              ? 'Running'
                              : c.enabled
                                ? 'Active'
                                : 'Paused'}
                        </Pill>
                        <Button
                          variant="action"
                          className="end"
                          onClick={() => open({ type: 'run', rule: r })}
                          disabled={locked || example}
                        >
                          <Play />
                          {r.approval ? 'Review run' : 'Run now'}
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
                        {r.approval ? (
                          <small>Waiting since {stamp(r.approval.at)}</small>
                        ) : (
                          c.enabled && (
                            <small>
                              {r.next
                                ? 'Next ' + stamp(r.next)
                                : c.frequency === 'meeting'
                                  ? 'Watching Calendar'
                                  : 'Watching for changes'}
                            </small>
                          )
                        )}
                        {c.requireApproval && !r.approval && <small>Approval required</small>}
                        {r.last && !running && (
                          <Button
                            variant="quiet"
                            className="end auto-report"
                            onClick={() => open({ type: 'inspect', id: r.id })}
                          >
                            <FileText />
                            {r.last.error ? 'Check run' : 'View results'} · {stamp(r.last.at)}
                          </Button>
                        )}
                      </div>
                      <BranchNote config={c} />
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
                  >
                    <span className="auto-icon">
                      <TwoToneIcon {...icons[i]} size="auto" />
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
          {rule && dialog?.type === 'delete' && (
            <ConfirmDialog
              title="Delete automation?"
              action="Delete automation"
              error={error}
              pending={pending}
              onCancel={() => open()}
              onConfirm={() => submit('DELETE', '/' + rule.id)}
            >
              This removes “{rule.config.name}”, its saved versions and its latest report. Existing tasks and
              review suggestions stay in Span.
            </ConfirmDialog>
          )}
          {rule && dialog?.type === 'run' && (
            <Modal
              title={decision ? 'Review scheduled run' : 'Run automation'}
              size="compact"
              onClose={() => open()}
              busy={pending}
              footer={
                <>
                  <Button variant="quiet" disabled={pending} onClick={() => open()}>
                    Cancel
                  </Button>
                  {decision && (
                    <Button variant="action" disabled={locked} onClick={() => submit('DELETE', decision)}>
                      Skip
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    disabled={locked}
                    onClick={() => submit('POST', decision || '/' + rule.id + '/runs')}
                  >
                    {pending ? 'Submitting…' : decision ? 'Approve and run' : 'Run once'}
                  </Button>
                </>
              }
            >
              <div className="pub-body auto-detail">
                <strong>{rule.config.name}</strong>
                <div>{rule.config.instructions}</div>
                <small>
                  {rule.approval && (
                    <>Waiting since {stamp(rule.approval.at)}. Skip to wait for the next occurrence. </>
                  )}
                  Share current data from these sources with {agentNames[rule.config.agent]} once. This may
                  use plan quota.
                </small>
                <BranchNote config={rule.config} details />
                <small>
                  {rule.config.briefing
                    ? 'Output stays in this workflow as a briefing.'
                    : 'Suggestions go to AI sync for review.'}
                </small>
                {rule.config.sources.map((s) => (
                  <div key={s.id} className="line">
                    <IntegrationLogo id={s.id} />
                    {sources[s.id].name} · {s.scope}
                  </div>
                ))}
                {rule.config.frequency === 'meeting' && (
                  <small>
                    {decision
                      ? 'Only meetings still in the original upcoming window qualify.'
                      : 'A manual run checks the next six eligible events.'}
                  </small>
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
        </>
      )}
    </motion.div>
  )
}
