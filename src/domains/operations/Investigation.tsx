import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useMemo, useState } from 'react'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { Anchor, Button, Panel, Pill, Select } from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import { environments, timestamp } from './domain'
import { example } from '../workspace/repository'
import { isContributor } from '../workspace/identity'
import { incidentGraphLink } from './infrastructureScope'
import { serviceScope } from './infrastructure'
import { useInfrastructure } from './Monitoring'
import { recoveryReview } from './incidentRecovery'
import { RecoveryChecks } from './RecoveryChecks'
import { investigate } from './investigate'
import { runbookSteps, type Environment } from './runbooks'
import './investigation.css'

type Props = { items: RecordItem[]; focus: RecordItem; now: number }
export function Investigation({ items, focus, now }: Props) {
  const live = serviceScope(useInfrastructure(), focus.incident?.serviceId ?? focus.id)
  const [selection, choose] = useState<Environment>()
  const environment = selection ?? live.environment ?? 'Production'
  const result = useMemo(
    () => investigate(items, focus, live, now, environment),
    [items, focus, live, now, environment],
  )
  if (!result) return null
  const { upstream, suspect, leads, blast, byId, active } = result
  const recovery = recoveryReview(focus, result, live, now)
  const name = (id: string) => byId.get(id)?.title ?? id
  const service = (id: string) => (
    <Anchor className="quiet" href={'#/services/' + id + '?tab=dependencies'}>
      {name(id)}
    </Anchor>
  )
  const current = live.environment === result.environment && active
  const heading = suspect.cause
    ? suspect.id === result.root
      ? 'Recorded cause'
      : 'Linked cause of upstream incident'
    : leads.length
      ? 'Investigate first'
      : 'Service dependencies'
  const guides = leads.filter((x) => x.match)
  const path = (steps: typeof suspect.steps) =>
    steps
      .map((e) => name(e.from))
      .concat(name(steps.at(-1)!.to))
      .join(' → ')
  return (
    <Panel className="investigation" aria-label="Infrastructure investigation">
      <div className="line investigation-head">
        <TwoToneIcon {...workspaceGlyphs.knowledge} size="auto" />
        <strong>Investigation</strong>
        {focus.incident ? (
          <Pill tone="neutral">{result.environment}</Pill>
        ) : (
          <Select<Environment>
            label="Investigation environment"
            options={environments.map((value) => ({ value, label: value }))}
            value={environment}
            onChange={choose}
          />
        )}
        {focus.incident && (
          <Anchor className="quiet" href={'#/knowledge?incident=' + encodeURIComponent(focus.id)}>
            View on graph
          </Anchor>
        )}
        <small className="end">
          {!active
            ? 'Historical incident'
            : current && live.at
              ? [example ? 'Simulated' : undefined, live.context, live.namespace, timestamp(live.at)]
                  .filter(Boolean)
                  .join(' · ')
              : live.status === 'disabled'
                ? 'Catalog only'
                : live.status === 'ready'
                  ? 'No monitoring for this environment'
                  : 'Monitoring ' + live.status}
        </small>
      </div>
      {current && !!live.missing.length && (
        <small role="status">Incomplete evidence · {live.missing.join(', ')}</small>
      )}
      <div>
        <strong>
          {heading} · {name(suspect.id)}
        </strong>
        {suspect.cause ? (
          <div>
            <Anchor className="quiet" href={'#/deployments/' + suspect.cause.id}>
              Deployment {suspect.cause.title} · {timestamp(suspect.cause.deployment!.at)}
            </Anchor>
          </div>
        ) : (
          <p>
            {leads.length
              ? 'Signals suggest where to look. A cause has not been confirmed.'
              : 'No active evidence establishes a cause.'}
          </p>
        )}
        {suspect.id !== result.root && (
          <p>
            {path(suspect.steps)}
            {suspect.cause ? ' · Causality across services is unconfirmed.' : ''}
          </p>
        )}
      </div>
      {recovery && <RecoveryChecks review={recovery} />}
      {!!result.checks.length && (
        <Panel className="investigation-steps">
          <strong>Checks for {name(suspect.id)}</strong>
          <ol>
            {result.checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ol>
        </Panel>
      )}
      <Panel>
        <strong>Evidence</strong>
        {upstream.map((p) => (
          <div className="investigation-row" key={p.id}>
            <div>
              {service(p.id)} <small>· {byId.get(p.id)?.service?.teamName}</small>
            </div>
            {!!p.steps.length && (
              <small>
                {path(p.steps)} · {[...new Set(p.steps.flatMap((e) => e.sources))].join(', ')}
              </small>
            )}
            {p.outages.map((o) => (
              <div key={o.id}>
                <Anchor
                  href={
                    isContributor
                      ? '#/knowledge?incident=' + encodeURIComponent(o.id)
                      : incidentGraphLink(
                          o.id,
                          live.services.some((s) => s.id === o.incident.serviceId) ? live : undefined,
                          o.incident.environment,
                        )
                  }
                  className="quiet"
                >
                  {o.incident.severity} · {o.title}
                </Anchor>
              </div>
            ))}
            {p.rows.map((r, index) => (
              <div className={r.unhealthy ? 'investigation-signal' : ''} key={index}>
                {r.source} · {r.name && r.name + ' · '}
                {r.text}
              </div>
            ))}
            {p.recent && !p.cause && (
              <Anchor className="quiet" href={'#/deployments/' + p.recent.id}>
                Recent deployment · {p.recent.title} · {timestamp(p.recent.deployment.at)}
              </Anchor>
            )}
          </div>
        ))}
      </Panel>
      <Panel>
        <strong>Potential blast radius · {blast.length}</strong>
        <p>
          {blast.length
            ? 'Services that depend on ' + name(suspect.id) + '. Impact is unconfirmed.'
            : 'No dependent services found in the available data.'}
        </p>
        {!!result.routes.length && <div>Routes to check · {result.routes.join(', ')}</div>}
        {blast.map((p) => (
          <div className="investigation-row" key={p.id}>
            {service(p.id)} · {byId.get(p.id)?.service?.teamName}
            <div>
              <small>
                {path([...p.steps].reverse())} · {[...new Set(p.steps.flatMap((e) => e.sources))].join(', ')}
              </small>
            </div>
          </div>
        ))}
      </Panel>
      {active && (
        <Panel>
          <strong>Recovery recommendations</strong>
          {guides.map((lead) => {
            const { book, matches } = lead.match!
            return (
              <div className="investigation-row" key={book.id}>
                <Anchor className="quiet" href={'#/documents/' + book.id}>
                  <TwoToneIcon {...workspaceGlyphs.impact} size="auto" /> {book.title}
                </Anchor>
                <p>
                  {name(lead.id)} · Matched {matches.join(', ')} · Updated {timestamp(book.updated)}
                </p>
                {runbookSteps(book).map(([label, steps]) =>
                  steps.length ? (
                    <div className="investigation-steps" key={label}>
                      <strong>{label}</strong>
                      <ol>
                        {steps.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  ) : null,
                )}
              </div>
            )
          })}
          {!guides.length && <p>No unambiguous symptom match in a scoped runbook.</p>}
          {byId.get(suspect.id)?.service?.runbook && (
            <Anchor
              className="quiet"
              target="_blank"
              rel="noreferrer"
              href={byId.get(suspect.id)!.service!.runbook!}
            >
              Open service runbook
            </Anchor>
          )}
          <p>Read-only · Review the evidence and obtain approval before changing infrastructure.</p>
        </Panel>
      )}
    </Panel>
  )
}

// Surface firing signals even when no incident has been recorded yet.
export function InfrastructureWatch({ items, now }: { items: RecordItem[]; now: number }) {
  const live = useInfrastructure()
  const [selected, pick] = useState<string>()
  const ids = useMemo(
    () =>
      new Set(
        (live.scopes ?? [live])
          .flatMap((s) => s.observations)
          .filter((r) => r.unhealthy)
          .map((r) => r.service),
      ),
    [live],
  )
  const rows = useMemo(
    () =>
      items
        .filter((r) => r.service && ids.has(r.id))
        .map((r) => ({ r, report: investigate(items, r, live, now) })),
    [items, live, now, ids],
  )
  if (!rows.length)
    return live.missing.length || live.status === 'unavailable' || live.status === 'stale' ? (
      <small role="status">
        Incomplete infrastructure monitoring · {live.missing.join(', ') || live.status}
      </small>
    ) : null
  return (
    <Panel aria-label="Infrastructure alerts">
      <h2>
        Infrastructure alerts{' '}
        <small>
          {example && 'Simulated · '}
          {live.scopes && live.scopes.length > 1 ? 'Across clusters' : live.environment} · {rows.length}
        </small>
      </h2>
      {rows.map(({ r, report }) => (
        <div key={r.id}>
          <Button
            className="line ops-alert"
            aria-label={r.title + ' · Investigate infrastructure'}
            aria-expanded={selected === r.id}
            onClick={() => pick(selected === r.id ? undefined : r.id)}
          >
            <TriangleAlert />
            <strong>{r.title}</strong>
            {live.scopes && live.scopes.length > 1 && (
              <small>
                {serviceScope(live, r.id).context} · {serviceScope(live, r.id).namespace}
              </small>
            )}
            {report?.suspect && (
              <small className="ops-lead">
                Check {report.byId.get(report.suspect.id)?.title} ·{' '}
                {[...new Set(report.suspect.signals.map((s) => s.source))].join(', ') || 'Incident'}
              </small>
            )}
            <span className="end">
              {report?.blast.length ?? 0} dependent {report?.blast.length === 1 ? 'service' : 'services'}
              {report?.leads.some((lead) => lead.match) ? ' · Runbook matched' : ''}
            </span>
            <ChevronRight />
          </Button>
          {selected === r.id && <Investigation items={items} focus={r} now={now} />}
        </div>
      ))}
    </Panel>
  )
}
