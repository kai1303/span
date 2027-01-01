import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Anchor, Button, Disclosure } from '../../design-system'
import { SourceDeck } from '../../design-system/SourceDeck'
import { endpoint, example } from '../workspace/repository'
import { useFactoryScope } from './FactoryScope'
import { sampleBriefings } from './example'
import { briefingForVisit, sourceDetails, turnLabel, type Briefing } from './knowledge'
import { lessonHref, lessonSummary, useEvidence, type FactoryLesson } from './lesson'
import { active, date, type Run, type Visit } from './model'

export function KnowledgePanel({ visit }: { visit: Visit }) {
  const { run } = visit
  const [details, setDetails] = useState<{ reads: Briefing[]; savedLesson?: FactoryLesson }>()
  const [failed, setFailed] = useState(false)
  const [retry, refresh] = useState(0)
  const items = useFactoryScope()?.items
  // Refresh at job and turn boundaries, never for individual streamed tokens.
  const progress = run.turns?.map((t) => (t.elapsedMs != null ? 'done' : t.threadId || 'starting')).join(',')
  const reports = run.turns?.reduce(
    (n, t) =>
      n +
      t.activity.filter((event) => {
        const tool = event.tool as { name?: string; outcome?: string } | undefined
        return tool?.name === 'record_knowledge_use' && tool.outcome === 'success'
      }).length,
    0,
  )
  const checks = run.events.filter((event) => event.startsWith('Knowledge ')).join()
  const id = run.id
  useEffect(() => {
    if (example) return
    const controller = new AbortController()
    const reload = () => refresh((n) => n + 1)
    window.addEventListener('focus', reload)
    setFailed(false)
    fetch(endpoint + '/factory/runs/' + encodeURIComponent(id) + '/knowledge', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw Error()
        const data = await response.json()
        if (!controller.signal.aborted) setDetails(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => {
      controller.abort()
      window.removeEventListener('focus', reload)
    }
  }, [id, run.stage, progress, reports, checks, items, retry])
  const history = example ? sampleBriefings(run) : details?.reads
  if (failed)
    return (
      <div role="alert">
        Couldn’t load knowledge for this task.{' '}
        <Button variant="quiet" onClick={() => refresh((n) => n + 1)}>
          Retry
        </Button>
      </div>
    )
  if (!history) return <small role="status">Loading knowledge…</small>
  if (!history.length)
    return (
      <div>
        <p>
          {active(run) && !checks
            ? 'Waiting for the knowledge check…'
            : 'No source details were recorded for this run.'}
        </p>
        {run.events
          .filter((e) => e.startsWith('Knowledge '))
          .map((e, i) => (
            <small key={i}>{e}</small>
          ))}
      </div>
    )
  const selected = briefingForVisit(history, visit)
  return (
    <div className="sf-knowledge" aria-label="Task knowledge" role="region">
      <h3>{run.title}</h3>
      {details?.savedLesson && (
        <div className="sf-knowledge-source">
          <Anchor className="sf-source-link" href={lessonHref(run.id)}>
            {details.savedLesson.decision || details.savedLesson.rollbacks?.length
              ? 'View lesson history'
              : 'Saved for future tasks'}{' '}
            <ArrowUpRight size={13} />
          </Anchor>
          <p>{lessonSummary(details.savedLesson)}</p>
        </div>
      )}
      {details?.savedLesson && <strong>Knowledge supplied to this task</strong>}
      <ReadDetails run={run} read={selected} />
      {history
        .slice()
        .reverse()
        .map((read, i) => {
          if (read === selected) return null
          const count = read.sources.reduce((n, s) => n + s.uses.length, 0)
          const label = read.at < selected.at ? 'Earlier briefing' : 'Later briefing'
          return (
            <Disclosure
              key={read.at}
              label={
                label +
                ' ' +
                (history.length - i) +
                ' · ' +
                count +
                (count === 1 ? ' reported action' : ' reported actions')
              }
            >
              <ReadDetails run={run} read={read} />
            </Disclosure>
          )
        })}
    </div>
  )
}

function ReadDetails({ run, read }: { run: Run; read: Briefing }) {
  const stage = (i: number) => (example ? ['Intake', 'Coding', 'Testing', 'Review'][i] : turnLabel(run, i))
  const recipients = [...new Set(read.turns.map(stage))]
  const sources = [...read.sources].sort((a, b) => Number(!!b.uses.length) - Number(!!a.uses.length))
  const used = sources.filter((s) => s.uses.length).length
  const total = sources.length + read.unavailable
  if (read.revision == null)
    return <p>Knowledge was unavailable at {date(read.at)}. Factory continued without a briefing.</p>
  return (
    <div className="sf-knowledge">
      <small>
        {date(read.at)} · Workspace revision {read.revision}
      </small>
      {total === 0 ? (
        <p>No related sources were found for this task.</p>
      ) : (
        <>
          <strong>
            {total} {total === 1 ? 'source' : 'sources'} · {used} with agent-reported use
          </strong>
          <small>
            {recipients.length
              ? 'Supplied to ' + recipients.join(', ')
              : 'No agent has received this briefing yet.'}
          </small>
          {read.unavailable > 0 && (
            <small>
              {read.unavailable} {read.unavailable === 1 ? 'source is' : 'sources are'} hidden because the
              original information changed or is no longer available.
            </small>
          )}
          <SourceDeck
            key={read.at}
            sources={sources.map(({ source, uses, outcome }) => {
              const result = outcome && useEvidence(outcome)
              const { title, kind, detail, href } = sourceDetails(source)
              return {
                kind,
                title,
                note: uses.length
                  ? uses.length + (uses.length === 1 ? ' action' : ' actions')
                  : 'No use reported',
                detail: (
                  <>
                    {href && (!example || 'session' in source) ? (
                      <Anchor href={href} className="sf-source-link">
                        {title} <ArrowUpRight size={13} />
                      </Anchor>
                    ) : (
                      <strong>{title}</strong>
                    )}
                    {detail && <p>{detail}</p>}
                    {uses.map(({ turn, action }) => (
                      <div className="sf-knowledge-use" key={turn + action}>
                        <strong>{stage(turn)}</strong>
                        <p>{action}</p>
                      </div>
                    ))}
                    {result && (
                      <div className="sf-knowledge-use">
                        <strong>Lesson outcome · {result.label}</strong>
                        {result.reason && <p>Delivery assessment · {result.reason}</p>}
                        <small>{result.detail}</small>
                      </div>
                    )}
                  </>
                ),
              }
            })}
          />
        </>
      )}
    </div>
  )
}
