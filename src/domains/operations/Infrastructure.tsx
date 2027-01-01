import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useMemo } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight, TriangleAlert } from 'lucide-react'
import { Anchor, Button, Panel, Select, Switcher, useControlMotion } from '../../design-system'
import type { ExtensionProps } from '../../shell/extensions'
import { InfrastructureSetup } from '../workspace/InfrastructureSetup'
import { catalog } from '../workspace/integrationCatalog'
import { useIntegrationSetup } from '../workspace/useIntegrationSetup'
import { example } from '../workspace/repository'
import { useInfrastructure, InfrastructureProvider } from './Monitoring'
import { InfrastructureWatch, Investigation } from './Investigation'
import { InfrastructureResources } from './InfrastructureResources'
import { InfrastructureFilters } from './InfrastructureFilters'
import {
  incidentGraphLink,
  infrastructureLink,
  infrastructureScope,
  keyOf,
  nameOf,
} from './infrastructureScope'
import { timestamp } from './domain'
import { runbooks } from './runbooks'
import { reportable } from '../insights/privacy'
import type { Topology } from './infrastructure'
import './infrastructure.css'

const views = ['Overview', 'Topology', 'Resources', 'Investigations', 'Runbooks', 'Integrations'] as const
type View = (typeof views)[number]
function Connections() {
  const { connections, open, dialog } = useIntegrationSetup()
  return (
    <>
      <InfrastructureSetup
        dedicated
        mine={false}
        filter="Any status"
        grafana={connections.grafana?.connected}
        openGrafana={() => open(catalog.find((item) => item.id === 'grafana'))}
      />
      {dialog}
    </>
  )
}

export default function Infrastructure({ items, now, query, children }: ExtensionProps) {
  const live = useInfrastructure()
  const { reveal, update } = useControlMotion()
  const params = new URLSearchParams(query)
  const view = views.find((v) => v.toLowerCase() === params.get('view')) ?? 'Overview'
  const scope = useMemo(() => infrastructureScope(live, query), [live, query])
  const { environment, all, key, scopes, filtered } = scope
  const service = params.get('service')
  const monitored = new Map(scopes.flatMap((s) => s.services.map((row) => [row.id, s] as const)))
  const showCatalog = example && !all.length && !key
  const visible = reportable(items)
  const services = visible.filter((r) => r.service && (monitored.has(r.id) || showCatalog))
  const serviceIds = new Set(services.map((s) => s.id))
  const included = (id: string, env: string) =>
    serviceIds.has(id) && (showCatalog || monitored.get(id)?.environment === env)
  const problems = new Set(
    scopes.flatMap((s) => s.observations.filter((o) => o.unhealthy).map((o) => o.service)),
  )
  const books = runbooks(items).filter((b) => included(b.service, b.environment))
  // Last known membership is only for saved incidents. Keep telemetry and service counts live.
  const incomplete = scopes.some((s) => s.status !== 'ready')
  const lastKnown = new Map(
    scopes.flatMap((s) => (s.lastKnownServiceIds ?? []).map((id) => [id, s] as const)),
  )
  const incidents = visible.filter(
    ({ incident }) =>
      incident &&
      (included(incident.serviceId, incident.environment) ||
        lastKnown.get(incident.serviceId)?.environment === incident.environment) &&
      incident.at <= now &&
      (incident.resolvedAt ?? Infinity) > now,
  )
  function go(next: View, target: Topology | string | null = key, env: string = environment) {
    location.hash = infrastructureLink(next, target, env)
  }
  const incidentLink = (r: (typeof incidents)[number]) =>
    lastKnown.has(r.incident!.serviceId)
      ? '#/incidents/' + encodeURIComponent(r.id)
      : incidentGraphLink(r.id, key, environment, true)
  const focus = services.find((r) => r.id === service)
  const topology = view === 'Topology'
  const settings = view === 'Integrations'
  return (
    <motion.div {...reveal} className="ops infra" data-topology={topology || undefined}>
      <div className="infra-tabs">
        <Switcher
          fit
          label="Infrastructure views"
          options={views}
          value={view}
          onChange={(v) => go(v)}
          panelId="infra-body"
        />
      </div>
      {!settings && !topology && (example || live.enabled) && (
        <div className="line infra-bar">
          {example && <small>{showCatalog ? 'Example catalog' : 'Simulated'}</small>}
          {!!all.length && <InfrastructureFilters scope={scope} change={(s, env) => go(view, s, env)} />}
        </div>
      )}
      <motion.div
        {...update}
        key={view}
        role="tabpanel"
        id="infra-body"
        aria-label={view}
        className="infra-body"
      >
        {topology ? (
          children
        ) : settings ? (
          example ? (
            <p>Example data is isolated. Connect clusters from your personal workspace.</p>
          ) : (
            <Connections />
          )
        ) : !example && (!live.enabled || !all.length) ? (
          <Panel className="infra-start">
            <TwoToneIcon {...workspaceGlyphs.infrastructure} size="auto" />
            <h2>
              {live.status === 'unavailable'
                ? 'Infrastructure unavailable'
                : live.enabled
                  ? 'Connect your first cluster'
                  : 'Infrastructure'}
            </h2>
            <p>
              Discover services and dependencies, trace incidents and find recovery steps in your runbooks.
            </p>
            <Button variant="primary" onClick={() => go('Integrations')}>
              {live.enabled ? 'Add a connection' : 'Manage extension'}
            </Button>
          </Panel>
        ) : (
          <>
            <div className="line infra-summary">
              <span>{services.length} services</span>
              <span data-warning={!!problems.size}>
                {problems.size} flagged {problems.size === 1 ? 'service' : 'services'}
              </span>
              <span>
                {incomplete && !incidents.length
                  ? 'Incident coverage incomplete'
                  : incidents.length + (incidents.length === 1 ? ' open incident' : ' open incidents')}
              </span>
              <span>{books.length} runbooks</span>
            </div>
            {incomplete && (
              <small role="status">
                Incident coverage is incomplete. Where discovery is unavailable, Span uses the last known
                service list.{' '}
                <Anchor className="quiet" href="#/incidents">
                  View all incidents
                </Anchor>
              </small>
            )}
            {!!filtered.ambiguousGrafana.size && (
              <small role="status">Some Grafana alerts need a cluster label to verify recovery.</small>
            )}
            {scopes.map(
              (s) =>
                (s.status !== 'ready' || !!s.missing.length) && (
                  <small role="status" key={keyOf(s)}>
                    {nameOf(s)} ·{' '}
                    {s.status === 'disabled'
                      ? 'Paused'
                      : s.status === 'ready'
                        ? 'Missing ' + s.missing.join(', ')
                        : s.status}
                  </small>
                ),
            )}
            {scopes.some((s) => s.status === 'loading') && !services.length && !incidents.length ? (
              <p role="status">Discovering services…</p>
            ) : !scopes.length && !showCatalog ? (
              <p>No clusters in this environment.</p>
            ) : view === 'Overview' ? (
              <>
                {!!scopes.length && (
                  <Panel>
                    <h2>Cluster health</h2>
                    {scopes.map((s) => (
                      <Button key={keyOf(s)} className="line infra-row" onClick={() => go('Topology', s)}>
                        <TwoToneIcon {...workspaceGlyphs.infrastructure} size="auto" />
                        <div>
                          <strong>{nameOf(s)}</strong>
                          <small>
                            {s.environment} · {s.status === 'disabled' ? 'Paused' : s.status}
                            {s.at && ' · ' + timestamp(s.at)}
                          </small>
                        </div>
                        <span className="end">
                          {s.services.length} services ·{' '}
                          {s.services.filter((row) => problems.has(row.id)).length} flagged
                        </span>
                        <ArrowUpRight />
                      </Button>
                    ))}
                  </Panel>
                )}
                <Panel>
                  <h2>Open incidents</h2>
                  {incidents.map((r) => (
                    <Anchor className="line infra-row" key={r.id} href={incidentLink(r)}>
                      <TriangleAlert />
                      {r.title}
                      <small className="end">
                        {r.incident!.severity} · {r.incident!.environment}
                      </small>
                      <ArrowUpRight />
                    </Anchor>
                  ))}
                  {!incidents.length && !incomplete && <p>No open incidents in this selection.</p>}
                </Panel>
                <Anchor className="quiet" href="#/services">
                  Service catalog <ArrowUpRight />
                </Anchor>
              </>
            ) : view === 'Runbooks' ? (
              <Panel>
                <h2>Recovery guides</h2>
                {books.map((b) => (
                  <Anchor className="line infra-row" key={b.id} href={'#/documents/' + b.id}>
                    <div>
                      {b.title}
                      <small>
                        {services.find((s) => s.id === b.service)?.title} · {b.environment}
                      </small>
                    </div>
                    <ArrowUpRight className="end" />
                  </Anchor>
                ))}
                {!books.length && <p>No runbook matches the selected services and environments.</p>}
              </Panel>
            ) : view === 'Investigations' ? (
              <InfrastructureProvider value={filtered}>
                <InfrastructureWatch items={items} now={now} />
                {incidents.map((r) => (
                  <Anchor className="line infra-row" key={r.id} href={incidentLink(r)}>
                    {r.title}
                    <ArrowUpRight className="end" />
                  </Anchor>
                ))}
                <Select<string>
                  label="Investigate a service"
                  value={focus?.id ?? ''}
                  options={[
                    { value: '', label: 'Investigate a service' },
                    ...services.map((s) => ({
                      value: s.id,
                      label: monitored.has(s.id) ? s.title + ' · ' + nameOf(monitored.get(s.id)!) : s.title,
                    })),
                  ]}
                  onChange={(id) => {
                    location.hash = infrastructureLink('Investigations', key, environment, id)
                  }}
                />
                {focus && <Investigation key={focus.id} items={items} now={now} focus={focus} />}
                {!focus && !problems.size && !incomplete && !filtered.ambiguousGrafana.size && (
                  <p>No active alerts. Select a service to inspect dependencies and recent changes.</p>
                )}
              </InfrastructureProvider>
            ) : (
              <InfrastructureResources
                key={JSON.stringify([environment, key])}
                items={items}
                live={filtered}
                catalogOnly={showCatalog}
                investigate={(id) => {
                  location.hash = infrastructureLink('Investigations', key, environment, id)
                }}
              />
            )}
          </>
        )}
      </motion.div>
    </motion.div>
  )
}
