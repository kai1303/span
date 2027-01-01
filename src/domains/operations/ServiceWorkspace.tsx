import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { runbooks } from './runbooks'
import { Investigation } from './Investigation'
import { useId, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'
import { Anchor, Button, EmptyState, Panel, Select, Switcher } from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import type { SummaryProps } from '../contracts'
import { state, type Catalog, type Registered } from './catalog'
import { environments, type Deployment } from './domain'
import { Dora } from './DoraDashboard'
import { options } from './Fields'
import { Rows, Status } from './Rows'
import { ServiceVersions } from './ServiceVersions'
import { releaseForService, serviceHistory, servicePath, serviceTabs, serviceView } from './service'
import './service.css'

type Props = SummaryProps & {
  service: Registered
  serviceQuery?: string
  c: Catalog
  children: ReactNode
}

export function ServiceWorkspace({
  service,
  serviceQuery = '',
  c,
  items,
  open,
  create,
  go,
  today,
  children,
}: Props) {
  const { reveal, update } = useControlMotion()
  const panel = useId()
  const { id, service: info } = service
  const { tab, environment } = serviceView(serviceQuery)
  const { releases, incidents, versions, dependencies, dependents } = serviceHistory(c, id)
  const history = tab === 'Deployments' || tab === 'Incidents'
  const scope = history ? environment : undefined
  const records = tab === 'Deployments' ? releases : incidents
  const rows = records.filter((r) => !scope || (r.deployment ?? r.incident)?.environment === scope)
  const deploy = (env: Deployment['environment'] = scope ?? 'Production') =>
    create('deployment', releaseForService(service, env, c.now))
  const report = () =>
    create('incident', {
      projectId: service.projectId,
      incident: {
        serviceId: id,
        environment: scope ?? 'Production',
        severity: 'SEV2',
        at: Math.floor(c.now / 60000) * 60000,
      },
    })
  const linked = (key: string) => (
    <Button variant="quiet" onClick={() => open(c.byId.get(key)!)}>
      {c.name(key)}
    </Button>
  )
  const active = c.open.get(id) ?? []
  return (
    <div className="scroll" tabIndex={-1}>
      <motion.div className="ops em-content service-workspace" {...reveal}>
        <div className="line ops-line">
          <div className="service-title">
            <div className="line ops-line">
              <h1>{service.title}</h1>
              <Status label={state(service, c)} />
            </div>
            <p>
              {info.teamName} · {info.tier} tier
            </p>
          </div>
          <Button variant="pill" onClick={report}>
            <TwoToneIcon {...workspaceGlyphs.incidents} size={16} /> New incident
          </Button>
          <Button variant="primary" onClick={() => deploy()}>
            <TwoToneIcon {...workspaceGlyphs.deployments} size={16} /> New deployment
          </Button>
        </div>
        <Switcher
          fit
          label="Service sections"
          options={serviceTabs}
          value={tab}
          panelId={panel}
          onChange={(next) => go(servicePath(id, next))}
        />
        <motion.div
          className="service-section"
          key={tab}
          {...update}
          role="tabpanel"
          aria-label={tab}
          id={panel}
        >
          {tab === 'Overview' && (
            <>
              <ServiceVersions {...{ versions, open, deploy, c }} />
              {!!active.length && (
                <>
                  <h2>
                    Open production incidents <small>{active.length}</small>
                  </h2>
                  <Rows page="incidents" rows={active} {...{ c, open }} />
                </>
              )}
              <Panel className="ops-block">
                <dl>
                  <div>
                    <dt>Owner</dt>
                    <dd>{service.owner ? linked(service.owner) : 'Unassigned'}</dd>
                  </div>
                  <div>
                    <dt>Project</dt>
                    <dd>{service.projectId ? linked(service.projectId) : 'No project'}</dd>
                  </div>
                  <div>
                    <dt>Service ID</dt>
                    <dd>
                      <code>{id}</code>
                    </dd>
                  </div>
                </dl>
                {service.body && <p className="ops-body">{service.body}</p>}
                {(info.repository || info.runbook) && (
                  <div className="line ops-line">
                    {info.repository && (
                      <Anchor className="pill" href={info.repository} target="_blank" rel="noreferrer">
                        Repository <ArrowUpRight />
                      </Anchor>
                    )}
                    {info.runbook && (
                      <Anchor className="pill" href={info.runbook} target="_blank" rel="noreferrer">
                        Runbook <ArrowUpRight />
                      </Anchor>
                    )}
                  </div>
                )}
              </Panel>
              {children}
            </>
          )}
          {history && (
            <>
              <div className="line ops-line">
                <h2>
                  {tab} <small>{rows.length}</small>
                </h2>
                <Select<string>
                  label="Environment"
                  value={scope ?? ''}
                  options={[{ label: 'All environments', value: '' }, ...options(environments)]}
                  onChange={(env) => go(servicePath(id, tab, env ? 'environment=' + env : ''))}
                />
              </div>
              {rows.length ? (
                <Rows page={tab === 'Deployments' ? 'deployments' : 'incidents'} {...{ rows, c, open }} />
              ) : (
                <EmptyState variant="card">
                  No {tab.toLowerCase()} recorded{scope && ' in ' + scope}
                </EmptyState>
              )}
            </>
          )}
          {tab === 'DORA metrics' && (
            <Dora {...{ items, today, open, go }} now={c.now} serviceId={id} query={serviceQuery} />
          )}
          {tab === 'Dependencies' && (
            <>
              <Investigation items={items} focus={service} now={c.now} />
              <div className="line ops-line">
                <h2>Runbooks</h2>
                <Button
                  variant="pill"
                  className="end"
                  onClick={() =>
                    create('document', {
                      title: 'Runbook: ' + service.title,
                      body: [
                        'Service: ' + id,
                        'Environment: Production',
                        '## Symptoms',
                        '## Diagnostics',
                        '## Recovery',
                        '## Verification',
                      ].join('\n\n'),
                    })
                  }
                >
                  New runbook
                </Button>
              </div>
              {runbooks(items)
                .filter((book) => book.service === id)
                .map((book) => (
                  <div key={book.id}>
                    <Anchor className="pill" href={'#/documents/' + book.id}>
                      {book.title} · {book.environment}
                      <ArrowUpRight />
                    </Anchor>
                  </div>
                ))}
              <h2>
                Catalog dependencies <small>{dependencies.length}</small>
              </h2>
              {dependencies.length ? (
                <Rows page="services" rows={dependencies} {...{ c, open }} />
              ) : (
                <EmptyState variant="inline">
                  No dependencies recorded. Use Edit service to add one.
                </EmptyState>
              )}
              <h2>
                Catalog dependents <small>{dependents.length}</small>
              </h2>
              {dependents.length ? (
                <Rows page="services" rows={dependents} {...{ c, open }} />
              ) : (
                <EmptyState variant="inline">No other service lists this dependency.</EmptyState>
              )}
            </>
          )}
        </motion.div>
      </motion.div>
    </div>
  )
}
