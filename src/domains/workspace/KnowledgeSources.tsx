import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, FileText, Sparkles } from 'lucide-react'
import { Button, Checkbox, Field, MultiSelect, Toggle } from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import { reportable } from '../insights/privacy'
import { AgentPicker } from './AgentPicker'
import { defaultAgent } from './agents'
import { IntegrationLogo } from './IntegrationLogo'
import type { Knowledge, KnowledgeChange, Selection } from './knowledge'

type Props = {
  items: RecordItem[]
  state: Knowledge
  busy: boolean
  footer: HTMLDivElement | null
  change: (request: KnowledgeChange) => Promise<boolean>
  close: (started: boolean) => void
}

const providers = {
  slack: ['Slack mentions', 'Up to 40 recent synced mentions', 'Connect Slack and enable Mentions.'],
  googlemeet: [
    'Google Meet transcripts',
    'Up to 5 synced meetings',
    'Connect Google Meet and enable transcripts.',
  ],
}

export function KnowledgeSources({ items, state, busy, footer, change, close }: Props) {
  const { selection, available, next } = state
  const docs = reportable(items).filter((row) => row.kind === 'document')
  const [draft, setDraft] = useState<Selection>(() => ({
    agent: selection?.agent ?? defaultAgent(),
    sources: available.filter((a) =>
      selection?.sources.some((s) => s.id === a.id && s.binding === a.binding),
    ),
    allDocuments: selection?.allDocuments,
    waiting: selection?.waiting,
    documents: selection?.documents.filter((id) => docs.some((r) => r.id === id)) ?? [],
  }))
  const [schedule, setSchedule] = useState(!selection || !!next)
  const [automatic, setAutomatic] = useState(!selection || !!state.automatic)
  const waiting = draft.waiting ?? []
  const count = draft.sources.length + waiting.length + (draft.allDocuments ? 1 : draft.documents.length)
  const overLimit = draft.documents.length > 20
  const stale =
    draft.sources.some((s) => !available.some((a) => a.id === s.id && a.binding === s.binding)) ||
    draft.documents.some((id) => !docs.some((r) => r.id === id))
  async function start() {
    const ready = available.filter((a) => waiting.some((id) => id === a.id))
    const plan = {
      ...draft,
      sources: [...draft.sources, ...ready],
      waiting: waiting.filter((id) => !ready.some((a) => a.id === id)),
    }
    if (await change({ method: 'POST', path: '/runs', body: { selection: plan, schedule, automatic } }))
      close(true)
  }
  return (
    <>
      <div className="kn-head">
        <h2>Knowledge sources</h2>
        {selection && (
          <Button variant="quiet" disabled={busy} onClick={() => close(false)}>
            Back to links
          </Button>
        )}
      </div>
      <p className="kn-caption">Choose the sources Span can use to update your knowledge graph.</p>
      <div className="kn-sources">
        {(['slack', 'googlemeet'] as const).map((id) => {
          const source = available.find((s) => s.id === id)
          const [label, hint, unavailable] = providers[id]
          return (
            <Field key={id} className="kn-source">
              <IntegrationLogo id={id} />
              <span className="kn-copy">
                <strong>{label}</strong>
                <small>
                  {source ? hint : schedule ? 'Start after connection. ' + unavailable : unavailable}
                </small>
              </span>
              <Checkbox
                aria-label={label}
                checked={waiting.includes(id) || draft.sources.some((s) => s.id === id)}
                disabled={busy || (!source && !schedule)}
                onChange={(e) => {
                  const checked = e.target.checked
                  setDraft({
                    ...draft,
                    sources:
                      checked && source
                        ? [...draft.sources, source]
                        : draft.sources.filter((s) => s.id !== id),
                    waiting: checked && !source ? [...waiting, id] : waiting.filter((app) => app !== id),
                  })
                }}
              />
            </Field>
          )
        })}
        <div className="kn-source kn-documents">
          <FileText aria-hidden />
          <div className="kn-copy">
            <strong>Span documents</strong>
            <small>
              {draft.allDocuments
                ? docs.length + ' eligible now'
                : docs.length
                  ? draft.documents.length + ' of 20 selected'
                  : 'No eligible documents'}
            </small>
          </div>
          <MultiSelect
            label="Choose documents"
            icon={<ChevronDown />}
            disabled={busy || !docs.length || draft.allDocuments}
            options={docs.map((r) => ({ label: r.title, value: r.id }))}
            value={draft.documents}
            onChange={(documents) => setDraft({ ...draft, documents })}
          />
        </div>
        <Field className="kn-option">
          {schedule ? 'All eligible documents, including future ones' : 'All eligible documents'}
          <Toggle
            disabled={busy}
            checked={!!draft.allDocuments}
            onChange={(e) => setDraft({ ...draft, allDocuments: e.target.checked, documents: [] })}
          />
        </Field>
      </div>
      {overLimit && (
        <div className="ai-warning" role="alert">
          Choose up to 20 documents.
        </div>
      )}
      {stale && (
        <div className="ai-warning" role="alert">
          A source changed.{' '}
          <Button
            variant="quiet"
            onClick={() => setDraft({ agent: draft.agent, sources: [], documents: [] })}
          >
            Reset selection
          </Button>
        </div>
      )}
      <div className="kn-options">
        <div className="kn-option">
          <span>Extract with</span>
          <AgentPicker
            value={draft.agent}
            label="Knowledge agent"
            disabled={busy}
            choose={(agent) => {
              if (draft.agent === agent) return
              setDraft({ agent, sources: [], documents: [] })
              setSchedule(true)
            }}
          />
        </div>
        <Field className="kn-option">
          Automatically accept corroborated links
          <Toggle disabled={busy} checked={automatic} onChange={(e) => setAutomatic(e.target.checked)} />
        </Field>
        <Field className="kn-option">
          Repeat every 4 hours
          <Toggle
            disabled={busy}
            checked={schedule}
            onChange={(e) => {
              setSchedule(e.target.checked)
              if (!e.target.checked) setDraft({ ...draft, waiting: [] })
            }}
          />
        </Field>
      </div>
      <p className="kn-caption">
        Each run shares up to 12 excerpts of 1,400 characters each and your certified glossary with the
        selected agent.{' '}
        {automatic
          ? 'Span rechecks selected excerpts for missing evidence. When two different apps agree, Span can certify types and add matching links. Other findings stay in review.'
          : 'Review new definitions in Ontology and approve links manually.'}
        {automatic && schedule && ' While catching up, Span checks the next batch after a minute.'}
      </p>
      {selection && (
        <p className="kn-caption">Running replaces the schedule and removes links from deselected sources.</p>
      )}
      {footer &&
        createPortal(
          <>
            <span className="ai-total" role="status">
              {count} {count === 1 ? 'source' : 'sources'} selected
            </span>
            <Button variant="primary" disabled={busy || !count || overLimit || stale} onClick={start}>
              <Sparkles />
              {schedule ? 'Extract and schedule' : 'Extract now'}
            </Button>
          </>,
          footer,
        )}
    </>
  )
}
