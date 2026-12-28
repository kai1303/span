import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import {
  Button,
  Checkbox,
  Field,
  Modal,
  SearchField,
  TextArea,
  toast,
} from '../../../design-system/primitives'
import { askSnapshot } from '../../../shell/askSnapshot'
import { AgentPicker } from '../../workspace/AgentPicker'
import { agentNames, defaultAgent } from '../../workspace/agents'
import { endpoint, example } from '../../workspace/repository'
import { newSession } from '../conversations'
import type { Evidence, Insights } from './evidence'
import {
  agendaSuggestions,
  appendTopics,
  changes,
  growthBody,
  outline,
  parsePreparation,
  preparationRequest,
  type Mode,
} from './preparation'
import type { MemberProps } from './MemberInsights'

type Props = { view: MemberProps; data: Insights; github: boolean; mode: Mode; close: () => void }
export function Preparation({ view, data, mode, github, close }: Props) {
  const { item, today, items, now, create, drafts } = view
  const agenda = mode === '1:1'
  const suggested = agenda ? agendaSuggestions(data, github) : []
  const sources = agenda ? [...changes(data, github), ...data.sources] : data.sources
  const [chosen, choose] = useState<Evidence[]>([])
  const [query, search] = useState('')
  const [agent, pick] = useState(defaultAgent)
  const [lines, write] = useState<string[]>([])
  const [error, warn] = useState('')
  const [busy, set] = useState<'agent' | 'save'>()
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const [meeting] = useState(data.next?.id)
  const stale = chosen.some(
    (a) =>
      !sources.some((b) => a.key === b.key && a.title === b.title && a.fact === b.fact && a.day === b.day),
  )
  const ready = !!lines.length
  const filtered = sources.filter((s) =>
    (s.fact + ' ' + s.title + ' ' + (s.pr?.repo ?? '')).toLowerCase().includes(query.toLowerCase().trim()),
  )
  const action = agenda
    ? meeting
      ? 'Add to next 1:1'
      : 'Schedule 1:1'
    : 'Open ' + (mode === 'Performance review' ? 'review' : mode.toLowerCase()) + ' draft'
  async function generate() {
    const job = new AbortController()
    controller.current = job
    set('agent')
    warn('')
    try {
      const text = await askSnapshot(endpoint)(preparationRequest(mode, chosen), agent, job.signal)
      if (!job.signal.aborted) write(parsePreparation(text, chosen.length))
    } catch (e) {
      if (!job.signal.aborted) warn((e as Error).message)
    } finally {
      if (controller.current === job) set(undefined)
    }
  }
  async function apply() {
    warn('')
    const points = lines.map((t) => t.trim().replace(/[\r\n]+/g, ' '))
    if (agenda) {
      if (meeting !== data.next?.id)
        return warn('The next meeting changed. Reopen preparation to confirm the date.')
      if (data.next) {
        set('save')
        const record = drafts.forRecord(data.next)
        const body = appendTopics(record.item.body, points)
        if (body !== record.item.body || record.error) {
          record.update({ body })
          if (!(await record.commit())) {
            set(undefined)
            const failed = drafts.forRecord(data.next)
            warn(failed.error || 'Could not update this agenda.')
            return
          }
        }
        toast.success('Agenda updated')
      } else create('meeting', { ...newSession(items, item, now), body: appendTopics('', points) })
    } else
      create('growth', {
        category: mode,
        sourceId: mode === 'Performance review' ? undefined : chosen.find((s) => s.record)?.record?.id,
        people: [item.id],
        start: today,
        title: mode + ' · ' + item.title,
        body: growthBody(mode, chosen, points, example),
      })
    close()
  }
  return (
    <Modal
      title={mode + ' preparation'}
      onClose={close}
      busy={busy === 'save'}
      footer={
        <>
          {ready ? (
            <>
              <Button
                variant="quiet"
                onClick={() => {
                  write([])
                  warn('')
                }}
              >
                Back
              </Button>
              <Button
                variant="primary"
                disabled={!!busy || stale || lines.some((t) => !t.trim())}
                onClick={apply}
              >
                {action}
              </Button>
            </>
          ) : busy ? (
            <Button
              variant="pill"
              onClick={() => {
                controller.current?.abort()
                set(undefined)
              }}
            >
              Stop generating
            </Button>
          ) : (
            <>
              <Button
                variant="pill"
                disabled={!chosen.length || stale}
                onClick={() => {
                  warn('')
                  write(chosen.map((s) => outline(mode, s)))
                }}
              >
                Local outline
              </Button>
              <Button
                variant="primary"
                disabled={!chosen.length || chosen.length > 12 || stale}
                onClick={generate}
              >
                <Sparkles />
                Draft with AI
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="pi-prep">
        <strong>
          {item.title} ·{' '}
          {agenda && data.next ? 'Next 1:1 on ' + data.next.start + ' at ' + data.next.time : mode}
        </strong>
        {ready ? (
          <>
            <small>
              Verify each suggestion against its source and edit before continuing.{' '}
              {agenda
                ? 'These points will be added to the agenda.'
                : 'You can edit the full entry before saving.'}
            </small>
            {chosen.map((s, i) => (
              <Field className="em-field" key={s.key}>
                <small>
                  {[s.fact, s.day, s.pr && s.pr.repo + ' #' + s.pr.number, s.title]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                <TextArea
                  rows={2}
                  value={lines[i]}
                  onChange={(e) => write(lines.map((line, j) => (j === i ? e.target.value : line)))}
                />
              </Field>
            ))}
          </>
        ) : (
          <>
            <small>
              Choose evidence from {data.current.from} to {data.current.through} or current responsibilities.
              Evaluations stay with you.
            </small>
            {agenda && suggested.length > 0 && (
              <div className="line pi-tools">
                <Button
                  variant="pill"
                  disabled={!!busy}
                  onClick={() => {
                    choose(suggested)
                    search('')
                    warn('')
                  }}
                >
                  Suggest topics
                </Button>
                <small>Review recent work, goals and open actions.</small>
              </div>
            )}
            <SearchField label="Filter evidence" value={query} onChange={(e) => search(e.target.value)} />
            <div className="pi-scroll">
              {!filtered.length && <small>No matching evidence.</small>}
              {filtered.map((s) => {
                const checked = chosen.some((v) => v.key === s.key)
                return (
                  <Field className="line pi-choice" key={s.key}>
                    <Checkbox
                      disabled={!!busy}
                      checked={checked}
                      onChange={() => {
                        warn('')
                        choose(checked ? chosen.filter((v) => v.key !== s.key) : [...chosen, s])
                      }}
                    />
                    <span>
                      <small>
                        {[s.fact, s.day, s.pr && s.pr.repo + ' #' + s.pr.number].filter(Boolean).join(' · ')}
                      </small>
                      {s.title}
                    </span>
                  </Field>
                )
              })}
            </div>
            <div className="line pi-tools">
              <AgentPicker label="Preparation agent" value={agent} choose={pick} disabled={!!busy} />
              {!!chosen.length && !busy && (
                <Button
                  variant="quiet"
                  onClick={() => {
                    choose([])
                    warn('')
                  }}
                >
                  Clear selection
                </Button>
              )}
              <small role="status">{busy ? 'Drafting…' : chosen.length + ' selected'}</small>
            </div>
            <small>
              Draft with AI sends up to 12 selected titles, labels and dates to {agentNames[agent]}. Local
              outlines stay on this computer.
            </small>
          </>
        )}
        {(error || stale) && (
          <small role="alert">{stale ? 'The evidence changed. Reopen preparation to refresh.' : error}</small>
        )}
      </div>
    </Modal>
  )
}
