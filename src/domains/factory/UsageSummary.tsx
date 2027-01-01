import { labels as profileLabels, workerLabels } from './factoryProfiles'
import { Panel, Pill } from '../../design-system'
import { stages, type Run } from './model'
import { duration, roles, tokenMix } from './metrics'
import { uniqueReceipts, usageSummary } from './usage'
import './metrics.css'

export function UsageSummary({ run }: { run: Run }) {
  const totals = usageSummary(run)
  const receipts = uniqueReceipts(run)
  const mix = tokenMix(receipts)
  const partial = mix.measured < receipts.length || totals.run.endsWith('partial')
  return (
    <Panel className="fm-run" role="group" aria-label="Token usage">
      <div>
        {run.factoryProfile && (
          <small>
            {profileLabels[run.factoryProfile.name]} · {run.factoryProfile.source} ·{' '}
            {workerLabels[run.factoryProfile.worker]} · Repair limit {run.factoryProfile.repairs}
          </small>
        )}
        <Pill tone="neutral">Run tokens · {totals.run}</Pill>
      </div>
      {stages.map(({ name }, i) => {
        const role = roles[i]
        const used = receipts.filter((r) => r.role === role)
        const turns = run.turns?.filter((t) => t.role === role) ?? []
        if (!turns.length && !totals.efforts[role]) return null
        const elapsed = turns.flatMap((t) => (t.elapsedMs == null ? [] : [t.elapsedMs]))
        const models = [...new Set(used.map((r) => r.model).filter(Boolean))]
        const profile = [...models, used.some((r) => r.auto) ? 'Auto' : null, totals.efforts[role]].filter(
          Boolean,
        )
        return (
          <div key={name} className="fm-run-row">
            <strong>{name}</strong>
            <span>{duration(elapsed.length ? elapsed.reduce((a, b) => a + b, 0) : null)}</span>
            <span>{totals[role] === 'Unavailable' ? '—' : totals[role] + ' tokens'}</span>
            {!!profile.length && <small>{profile.join(' · ')}</small>}
          </div>
        )
      })}
      {mix.measured > 0 && (
        <small>
          Cached input {mix.cached.toLocaleString()} · Uncached input {mix.uncached.toLocaleString()} · Output{' '}
          {mix.output.toLocaleString()}
          {partial && ' · Partial breakdown'}
        </small>
      )}
    </Panel>
  )
}
