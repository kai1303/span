import { useContext, useState, type ReactNode } from 'react'
import { AffectedWork, type WorkLinks } from './AffectedWork'
import { PriorityAdvice } from './PriorityAdvice'
import type { Advice } from './priorityMoves'
import { ArrowUpRight } from 'lucide-react'
import { Button, Select } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import { Recommendation, RecommendationContext } from '../Recommendation'
import { rankedActions, planLabel, rankingEvidence, actionRationale } from '../learning'
import type { Signal } from './briefingSignals'
import { impactLabel, type ImpactPath, type Impact } from './impactAnalysis'

type Props = Pick<SummaryProps, 'items' | 'today' | 'open'>

export function ImpactDetails({
  impact,
  items,
  open,
  management,
}: Pick<Props, 'items' | 'open'> & { impact: Impact; management?: WorkLinks }) {
  const [all, showAll] = useState(false)
  const [paths, showPaths] = useState(false)
  const { reported, affected, cycle, limited } = impact
  const showTrace = !management || impact.roots.some((entry) => entry.recordedCause)
  const roots = showTrace ? impact.roots : []
  if (!showTrace && !affected.length && !cycle && !limited) return null
  const limit = management ? 6 : 3
  const remaining = Math.max(0, roots.length - 2) + Math.max(0, affected.length - limit)
  function trace(entry: ImpactPath) {
    const record = items.find((r) => r.id === entry.id)
    const via = entry.ids
      .slice(1, -1)
      .map((id) => items.find((r) => r.id === id)?.title ?? affected.find((r) => r.id === id)?.title)
      .filter(Boolean)
    return (
      <div className="eb-path" key={entry.id}>
        {record ? (
          <Button variant="quiet" onClick={() => open(record)}>
            <span className="clip">{entry.title}</span>
            <ArrowUpRight />
          </Button>
        ) : (
          <span>{entry.title}</span>
        )}
        <small>{impactLabel(entry)}</small>
        <div>
          {entry.reason}
          {!paths && !!via.length && ' via ' + via.join(' → ')}
        </div>
        {paths && <div>{entry.path.join(' → ')}</div>}
      </div>
    )
  }
  return (
    <div className="eb-impact">
      {showTrace && (
        <>
          <strong>Root cause trace</strong>
          {reported && <p>Reported blocker · {reported}</p>}
          {!roots.length && !reported && <p>No upstream cause confirmed.</p>}
          {roots.some((r) => !r.recordedCause) && <p>Possible contributors to verify</p>}
          {(all ? roots : roots.slice(0, 2)).map(trace)}
        </>
      )}
      {!!affected.length && (
        <>
          <strong>
            Potential impact · {affected.length}
            {limited ? '+' : ''}
          </strong>
          {management ? (
            <AffectedWork
              {...management}
              {...{ items, open, affected, paths }}
              limit={all ? affected.length : limit}
            />
          ) : (
            (all ? affected : affected.slice(0, limit)).map(trace)
          )}
        </>
      )}
      <div className="line">
        {(roots.length > 0 || affected.length > 0) && (
          <Button variant="quiet" aria-expanded={paths} onClick={() => showPaths(!paths)}>
            {paths ? 'Hide paths' : 'Show paths'}
          </Button>
        )}
        {remaining > 0 && (
          <Button variant="quiet" aria-expanded={all} onClick={() => showAll(!all)}>
            {all ? 'Show less' : 'Show ' + remaining + ' more'}
          </Button>
        )}
      </div>
      {cycle && <p>Circular dependency detected. Verify the direction before acting.</p>}
      {limited && <p>Partial trace. Analysis stops after 8 steps or 160 records per direction.</p>}
    </div>
  )
}

export function RecoveryActions({
  finding,
  items,
  today,
  refresh,
  advice,
  create,
}: Pick<Props, 'items' | 'today'> & {
  finding: Signal
  refresh: () => void
  advice?: Advice[]
  create?: SummaryProps['create']
}) {
  const [choice, choose] = useState<{ id: string; rejected: boolean }>()
  const context = useContext(RecommendationContext)
  const [why, explain] = useState(false)
  const { ranked, best, explanation, reason } = rankedActions(
    finding,
    items,
    today,
    context?.briefing.preferences,
  )
  const current = ranked.find((p) => p.option.id === choice?.id && p.rejected === choice.rejected) ?? best
  const selected = current.option
  const merged = !!(advice && create && context)
  const options = (
    <>
      {ranked.length > 1 && (
        <div className="em-field eb-recovery">
          {!merged && 'Recovery action'}
          <Select
            label="Recovery action"
            value={selected.id}
            onChange={(id) => choose({ id, rejected: ranked.some((p) => p.option.id === id && p.rejected) })}
            options={ranked.map(({ option, plan }) => ({
              value: option.id,
              label:
                option.recovery?.label ??
                (plan.kind === 'date' && plan.row.kind === 'risk'
                  ? 'Change review date'
                  : planLabel(plan.kind)) + (merged && option === finding ? '' : ' · ' + option.title),
            }))}
          />
        </div>
      )}
      {selected === best.option && explanation && <small>{explanation}</small>}
    </>
  )
  const suggestion = (tools?: ReactNode) => (
    <>
      {!merged && options}
      <Recommendation
        key={selected.id}
        finding={selected}
        refresh={refresh}
        options={merged && options}
        tools={tools}
      />
      <Button variant="quiet" aria-expanded={why} onClick={() => explain(!why)}>
        {why ? 'Hide reasoning' : 'Why this action?'}
      </Button>
      {why && (
        <div className="eb-impact">
          <p>{actionRationale(selected, current.plan)}</p>
          <p>
            {selected !== best.option
              ? 'You selected an alternative. ' + planLabel(best.plan.kind) + ' ranks first. '
              : ''}
            {reason}
          </p>
          {ranked.map((candidate) => (
            <div className="eb-path" key={candidate.option.id}>
              <div>
                {candidate.option.recovery?.label ??
                  planLabel(candidate.plan.kind) + ' · ' + candidate.option.title}
              </div>
              <small>{rankingEvidence(candidate)}</small>
            </div>
          ))}
          {ranked.length > 1 && (
            <small>Resolution and follow-up count twice as much as approval and rejection.</small>
          )}
        </div>
      )}
    </>
  )
  if (!merged) return suggestion()
  return (
    <PriorityAdvice advice={advice} create={create} selected={selected} steps={current.plan.steps}>
      {suggestion}
    </PriorityAdvice>
  )
}
