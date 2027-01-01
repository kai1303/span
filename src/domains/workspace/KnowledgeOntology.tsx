import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import type { knowledgeMap } from './knowledgeMap'
import { useMemo, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, Sparkles } from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from '../../design-system/motion'
import {
  Anchor,
  Button,
  Collapse,
  EmptyState,
  Field,
  Input,
  SearchField,
  Switcher,
} from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import {
  knowledgeNames,
  type Decision,
  type Definition,
  type Knowledge,
  type KnowledgeChange,
} from './knowledge'
import { catalog, signature, type CatalogRow } from './ontology'
import './knowledge-ontology.css'

const sections = ['Entities', 'Relationships', 'Discovery'] as const
type Props = {
  items: RecordItem[]
  model: ReturnType<typeof knowledgeMap>
  state?: Knowledge
  example: boolean
  busy: boolean
  change: (request: KnowledgeChange) => Promise<boolean>
  review: () => void
  inspect: (id: string) => void
}

function DefinitionReview({
  d,
  busy,
  change,
  review,
}: Pick<Props, 'change' | 'busy' | 'review'> & { d: Definition }) {
  const previous = d.history
    .slice()
    .reverse()
    .find((h) => h.status === 'certified')
  const [description, describe] = useState(previous?.description ?? '')
  const [aliases, edit] = useState(previous?.aliases.join(', ') ?? '')
  const [history, toggle] = useState(false)
  const certified = d.status === 'certified'
  const approved = d.examples.filter((c) => c.approved).length
  const words = aliases
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
  const dirty =
    description.trim() !== previous?.description || words.join(', ') !== previous?.aliases.join(', ')
  function decide(status: Decision['status']) {
    return change({
      method: 'PATCH',
      path: `/ontology/${d.id}`,
      body: { status, description: description.trim(), aliases: words },
    })
  }
  return (
    <div className="ko-form">
      {d.examples.map((c) => (
        <div className="kg-evidence" key={c.id}>
          <p>“{c.quote}”</p>
          <small>
            {c.app === 'documents' ? 'Span' : knowledgeNames[c.app]} ·{' '}
            {c.url && /^(https:\/\/|#\/documents\/)/.test(c.url) ? (
              <Anchor href={c.url} target="_blank" rel="noreferrer">
                {c.title}
                <ArrowUpRight />
              </Anchor>
            ) : (
              c.title
            )}
          </small>
        </div>
      ))}
      {!d.examples.length && <small>No current evidence from the selected sources.</small>}
      {d.status !== 'dismissed' && (
        <>
          <Field>
            Meaning
            <Input
              value={description}
              maxLength={240}
              placeholder="What does this relationship mean?"
              onChange={(e) => describe(e.target.value)}
            />
          </Field>
          <Field>
            Aliases
            <Input
              value={aliases}
              maxLength={250}
              placeholder="Up to six phrases, separated by commas"
              onChange={(e) => edit(e.target.value)}
            />
          </Field>
          <small>
            {approved
              ? 'Changing or revoking this definition withdraws its links from the graph and agent.'
              : 'Certification makes the definition available for extraction. You can approve individual links in Review.'}
          </small>
        </>
      )}
      <div className="line">
        {d.status === 'dismissed' ? (
          <Button variant="action" disabled={busy || !d.examples.length} onClick={() => decide('pending')}>
            Reopen
          </Button>
        ) : (
          <>
            <Button variant="quiet" disabled={busy} onClick={() => decide('dismissed')}>
              {certified ? 'Revoke' : 'Dismiss'}
            </Button>
            {certified && d.examples.length > approved && (
              <Button variant="action" onClick={review}>
                Review links
              </Button>
            )}
            {(!certified || dirty) && (
              <Button
                variant="primary"
                disabled={
                  busy || !description.trim() || words.length > 6 || (!certified && !d.examples.length)
                }
                onClick={() => decide('certified')}
              >
                <Check />
                {certified ? 'Save revision' : 'Certify'}
              </Button>
            )}
          </>
        )}
        {!!d.history.length && (
          <Button variant="quiet" className="end" aria-expanded={history} onClick={() => toggle(!history)}>
            History · v{d.history.at(-1)?.version}
          </Button>
        )}
      </div>
      <Collapse open={history}>
        {d.history
          .slice()
          .reverse()
          .map((h) => (
            <p key={h.version}>
              v{h.version} · {h.automatic && 'Automatic · '}
              {h.status} · {new Date(h.at * 1000).toLocaleString()}
              <br />
              {[h.description, ...h.aliases].filter(Boolean).join(' · ')}
            </p>
          ))}
      </Collapse>
    </div>
  )
}

export function KnowledgeOntology(props: Props) {
  const { state, items, change, example, busy, inspect, review } = props
  const { model } = props
  const data = useMemo(() => catalog(items, state, model), [items, state, model])
  const pending = data.Discovery.filter((r) => r.definition?.status === 'pending').length
  const [section, switchTo] = useState<(typeof sections)[number]>(pending ? 'Discovery' : 'Entities')
  const [query, search] = useState('')
  const [expanded, expand] = useState('')
  const discovery = section === 'Discovery'
  const { update } = useControlMotion()
  const glyph = discovery
    ? workspaceGlyphs.briefing
    : section === 'Entities'
      ? workspaceGlyphs.ontology
      : workspaceGlyphs.knowledge
  const q = query.trim().toLowerCase()
  function matches(row: CatalogRow) {
    const revision = row.definition?.history.at(-1)
    return [row.label, row.detail, row.signature, revision?.description, ...(revision?.aliases ?? [])]
      .join(' ')
      .toLowerCase()
      .includes(q)
  }
  const rows = data[section].filter(matches)
  const selection = state?.selection
  const run = (rediscover: boolean) =>
    selection &&
    change({
      method: 'POST',
      path: '/runs',
      body: { selection, rediscover, schedule: !!state.next, automatic: !!state.automatic },
    })
  return (
    <motion.div role="region" {...update} className="ko" aria-label="Ontology">
      <div className="ko-body">
        <div className="line ko-title">
          <h2>Ontology</h2>
          <small>
            {data.Entities.length} entity types · {data.Relationships.length} relationships
          </small>
        </div>
        <div className="line ko-tools">
          <Switcher
            label="Ontology section"
            options={sections}
            fit
            value={section}
            count={(s) => (s === 'Discovery' ? pending || undefined : undefined)}
            onChange={(s) => {
              switchTo(s)
              expand('')
              search('')
            }}
          />
          <SearchField label="Search ontology" value={query} onChange={(e) => search(e.target.value)} />
        </div>
        {discovery && (
          <div className="ko-intro">
            <p>
              {example
                ? 'Discovery uses selected Slack messages, Meet transcripts, Notion and Confluence Cloud pages and Span documents in your personal workspace.'
                : state?.automatic
                  ? 'Span learns a relationship type when two apps use it. Matching facts enter the graph automatically when their records are unambiguous. Review exceptions below.'
                  : 'Check the original wording before certifying a definition.'}
            </p>
            {selection && (!state.automatic || !state.next) && (
              <small>
                Enable automation to check selected sources every 4 hours and accept matching evidence from
                two apps.
              </small>
            )}
            {selection && state.automatic && state.next && (
              <small>Automatic · Next check {new Date(state.next * 1000).toLocaleString()}</small>
            )}
            {!example && (
              <div className="line">
                <Button variant="action" onClick={review}>
                  {selection ? 'Review links and sources' : 'Choose sources'}
                </Button>
                {selection && (
                  <>
                    {(!state.automatic || !state.next) && (
                      <Button
                        variant="action"
                        disabled={busy}
                        onClick={() =>
                          change({
                            method: 'POST',
                            path: '/runs',
                            body: {
                              selection,
                              automatic: true,
                              schedule: true,
                              rediscover: !state.automatic,
                            },
                          })
                        }
                      >
                        Enable automation
                      </Button>
                    )}
                    <Button variant="quiet" disabled={busy} onClick={() => run(true)}>
                      Rescan from start
                    </Button>
                    <Button variant="primary" disabled={busy} onClick={() => run(false)}>
                      <Sparkles />
                      {busy ? 'Working…' : state.last?.remaining ? 'Continue extraction' : 'Extract new'}
                    </Button>
                  </>
                )}
              </div>
            )}
            {state?.last && !busy && (
              <small role="status">
                {state.last.error ||
                  `Last run · ${state.last.processed} ${state.last.processed === 1 ? 'excerpt' : 'excerpts'} checked · ${pending} ${pending === 1 ? 'definition' : 'definitions'} awaiting review`}
              </small>
            )}
          </div>
        )}
        {!rows.length && (
          <EmptyState variant="compact">
            {q ? 'No matching definitions.' : 'No definitions discovered yet.'}
          </EmptyState>
        )}
        {rows.map((r) => {
          const open = expanded === r.id
          const d = r.definition
          const n = r.samples.length
          const unit = discovery ? 'quote' : section === 'Entities' ? 'entity' : 'example'
          return (
            <article key={r.id}>
              <Button className="kg-row line" aria-expanded={open} onClick={() => expand(open ? '' : r.id)}>
                <TwoToneIcon {...glyph} size={16} />
                <span>{r.label}</span>
                <small className="ko-detail">{r.detail}</small>
                <small className="end">
                  {n} {n === 1 ? unit : unit === 'entity' ? 'entities' : unit + 's'}
                </small>
                <ChevronDown />
              </Button>
              <Collapse open={open}>
                {d && discovery ? (
                  <DefinitionReview
                    {...props}
                    d={d}
                    key={d.history.length + ':' + d.status + ':' + d.history.at(-1)?.version}
                  />
                ) : (
                  <div className="ko-samples">
                    {r.signature && <p>{r.signature}</p>}
                    {d && (
                      <p>
                        {signature(d.pattern)} · {d.history.at(-1)?.description}
                      </p>
                    )}
                    {r.pairs?.size ? (
                      <small>
                        {[...r.pairs].map(([name, count]) => name + ' (' + count + ')').join(' · ')}
                      </small>
                    ) : null}
                    {!n && <small>No examples in the current graph.</small>}
                    {r.samples.slice(0, 6).map((s, i) => (
                      <Button key={i} className="kg-neighbor line" onClick={() => inspect(s.id)}>
                        <span className="clip">{s.label}</span>
                        <ArrowUpRight className="end" />
                      </Button>
                    ))}
                    {n > 6 && <small>Showing 6 of {n}</small>}
                  </div>
                )}
              </Collapse>
            </article>
          )
        })}
      </div>
    </motion.div>
  )
}
