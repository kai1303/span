import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { ArrowUpRight, ChevronDown, RefreshCw } from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from '../../design-system/motion'
import { Button, Collapse, EmptyState, SearchField, Select, Tooltip } from '../../design-system/primitives'
import { knowledgeNames, type Claim, type Knowledge, type KnowledgeChange } from './knowledge'
import { KnowledgeCoverage } from './KnowledgeCoverage'
import type { Entry } from './knowledgeMap'
import { checks, type knowledgeQuality } from './qualityChecks'
import { typeName } from './ontology'
import { Recommendation } from './Recommendation'
import { ActionHistoryLinks } from './ActionHistory'
import './knowledge-ontology.css'
import './knowledge-quality.css'

const checksUI = {
  Conflicts: { icon: workspaceGlyphs.risks, label: 'Conflicting evidence' },
  Duplicates: { icon: workspaceGlyphs.documents, label: 'Possible duplicate' },
  Ownership: { icon: workspaceGlyphs.candidate, label: 'Missing owner' },
  Age: { icon: workspaceGlyphs.time, label: 'Older evidence' },
}
type Props = {
  report: ReturnType<typeof knowledgeQuality>
  inspect: (id: string) => void
  review: (c?: Claim) => void
  refresh?: () => void
  loading: boolean
  hasEntities: boolean
  state?: Knowledge
  entries: Map<string, Entry>
  busy: boolean
  change: (request: KnowledgeChange) => Promise<boolean>
}
const describe = (e: Entry) => typeName(e.row?.kind ?? e.type)
const providers = { ...knowledgeNames, documents: 'Span' }
export function KnowledgeQuality({
  report,
  inspect,
  review,
  refresh,
  loading,
  hasEntities,
  state,
  entries,
  busy,
  change,
}: Props) {
  const [filter, setFilter] = useState('All')
  const [query, search] = useState('')
  const [expanded, toggle] = useState<string>()
  const { update } = useControlMotion()
  const q = query.trim().toLowerCase()
  const findings = report.issues.filter(
    (f) =>
      (filter === 'All' || filter === f.check) &&
      (!q ||
        [
          f.title,
          checksUI[f.check].label,
          ...f.entries.map(describe),
          ...f.claims.flatMap((c) => [c.title, c.quote]),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q)),
  )
  return (
    <motion.div {...update} role="region" aria-label="Knowledge quality" className="ko kq">
      <div className="ko-body">
        <div className="line ko-title">
          <h2>Knowledge quality</h2>
          <small role="status">
            {loading
              ? 'Checking sources…'
              : report.issues.length === 1
                ? '1 finding'
                : report.issues.length + ' findings'}
          </small>
          {refresh && (
            <Tooltip
              className="end"
              hint="Refresh knowledge"
              aria-label="Refresh knowledge"
              variant="quiet"
              onClick={refresh}
            >
              <RefreshCw />
            </Tooltip>
          )}
        </div>
        {state?.gaps && (
          <KnowledgeCoverage
            state={state}
            entries={entries}
            inspect={inspect}
            review={review}
            busy={busy}
            change={change}
          />
        )}
        <ActionHistoryLinks />
        <div className="line ko-tools">
          <Select
            label="Filter findings"
            value={filter}
            options={['All', ...checks].map((value) => ({
              value,
              label:
                value === 'All'
                  ? 'All checks'
                  : value + ' · ' + report.counts[value as keyof typeof report.counts],
            }))}
            onChange={(v) => {
              setFilter(v)
              toggle(undefined)
            }}
          />
          <SearchField label="Search findings" value={query} onChange={(e) => search(e.target.value)} />
        </div>
        {!findings.length && (
          <EmptyState>
            <TwoToneIcon {...workspaceGlyphs.quality} size="auto" />
            {loading
              ? 'Checking knowledge…'
              : !hasEntities && !report.issues.length
                ? 'Add a record or connect a source to check your knowledge graph.'
                : report.issues.length
                  ? 'No findings match these filters.'
                  : 'No conflicts, possible duplicates, ownership gaps or older evidence found.'}
            {!loading && !hasEntities && !report.issues.length && refresh && (
              <Button variant="action" onClick={() => review()}>
                Review sources
              </Button>
            )}
          </EmptyState>
        )}
        {findings.map((f) => {
          const open = expanded === f.id
          const { icon, label } = checksUI[f.check]
          return (
            <article key={f.id}>
              <Button
                className="kg-row line"
                aria-expanded={open}
                onClick={() => toggle(open ? undefined : f.id)}
              >
                <TwoToneIcon {...icon} size={16} />
                <span>{f.title}</span>
                <small className="end ko-detail">{label}</small>
                <ChevronDown />
              </Button>
              <Collapse open={open}>
                <div className="ko-samples">
                  <p>{f.detail}</p>
                  {f.entries.map((e) => (
                    <Button key={e.id} className="kg-neighbor line" onClick={() => inspect(e.id)}>
                      <span className="clip">{e.label}</span>
                      <small>{describe(e)}</small>
                      <ArrowUpRight className="end" />
                    </Button>
                  ))}
                  {f.claims.map((c) => (
                    <div className="kg-evidence" key={c.id}>
                      <p>“{c.quote}”</p>
                      <div className="line">
                        <small>
                          {providers[c.app]} · {c.title}
                          {c.confidence && ' · Confidence ' + c.confidence.score + '/100'}
                        </small>
                        <Button variant="quiet" className="end" onClick={() => review(c)}>
                          Review link <ArrowUpRight />
                        </Button>
                      </div>
                    </div>
                  ))}
                  <Recommendation finding={f} refresh={refresh} />
                </div>
              </Collapse>
            </article>
          )
        })}
      </div>
    </motion.div>
  )
}
