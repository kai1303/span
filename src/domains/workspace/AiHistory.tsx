import { Button, Pill, EmptyState } from '../../design-system'
import { RotateCcw } from 'lucide-react'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { agentNames } from './agents'
import { sources, type SyncRun } from './syncReview'

type Props = { runs: SyncRun[]; busy: boolean; retry: (run: SyncRun) => void }
export function AiHistory({ runs, busy, retry }: Props) {
  if (!runs.length)
    return (
      <EmptyState variant="compact">
        <TwoToneIcon {...workspaceGlyphs.resume} size="auto" />
        <strong>No runs yet</strong>
        <small>Completed syncs and any errors will appear here.</small>
      </EmptyState>
    )
  return (
    <>
      {runs.map((run, i) => {
        const failures = run.sources.filter((s) => s.error)
        const failed = !!run.error || (!!failures.length && failures.length === run.sources.length)
        return (
          <article key={run.at + '-' + i} className="ai-run">
            <div className="line ai-wrap">
              <strong>
                {new Date(run.at * 1000).toLocaleString(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </strong>
              <Pill tone={failed ? 'negative' : failures.length ? 'warning' : 'positive'}>
                {failed ? 'Failed' : failures.length ? 'Partial' : 'Completed'}
              </Pill>
              {run.automation ? (
                <Pill tone="accent">{run.automation}</Pill>
              ) : (
                <Button variant="action" className="end" disabled={busy} onClick={() => retry(run)}>
                  <RotateCcw />
                  {run.error ? 'Retry' : failures.length ? 'Retry failed' : 'Run again'}
                </Button>
              )}
            </div>
            <small>
              {agentNames[run.agent ?? 'codex']}
              {run.secondAgent &&
                ' → ' +
                  (run.secondProfile ? run.secondProfile + ' · ' : '') +
                  agentNames[run.secondAgent]}{' '}
              · {run.records} {run.records === 1 ? 'record' : 'records'} ·{' '}
              {run.briefing
                ? 'Briefing only'
                : run.added + ' new ' + (run.added === 1 ? 'suggestion' : 'suggestions')}
            </small>
            <div className="line ai-wrap">
              {run.sources.map((s) => (
                <Pill key={s.app} tone={s.error ? 'negative' : 'neutral'}>
                  {sources[s.app].name} · {s.error ? 'Failed' : s.count}
                  {s.app === 'googlecalendar' && run.calendarDetails && !s.error && ' · Details enabled'}
                </Pill>
              ))}
            </div>
            {run.error && <div className="ai-warning">{run.error}</div>}
            {failures.map((s) => (
              <div key={s.app} className="ai-warning">
                {sources[s.app].name} · {s.error}
              </div>
            ))}
          </article>
        )
      })}
    </>
  )
}
