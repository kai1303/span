import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { recordGlyphs, workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { Investigation } from './Investigation'
import { useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowUpRight, Menu, Pencil, Plus } from 'lucide-react'
import { motion } from 'motion/react'
import { Anchor, Button, Panel } from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import type { DetailProps } from '../contracts'
import { names, type RecordItem } from '../../workspace'
import { catalog, state, failure, type Release } from './catalog'
import { duration, serviceId, timestamp } from './domain'
import { ReleaseTimeline } from './ReleaseTimeline'
import { ServiceWorkspace } from './ServiceWorkspace'
import { Rows, Status } from './Rows'

type Props = DetailProps & {
  serviceQuery?: string
  now: Date
  back: () => void
  show: () => void
  save: (r: RecordItem) => Promise<void>
  children: ReactNode
}
export function OperationsDetail(props: Props) {
  const { item: r, items, now, open, create, edit, back, show, save, children } = props
  const { reveal } = useControlMotion()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const c = catalog(items, now.getTime())
  const { deployment: d, incident: i } = r
  const event = d ?? i
  const id = serviceId(r)
  const service = c.byId.get(id)!
  const header = (
    <header className="topbar line em-head">
      <Button variant="quiet" className="mobile" aria-label="Open navigation" onClick={show}>
        <Menu />
      </Button>
      <Button variant="quiet" aria-label="Go back" onClick={back}>
        <ArrowLeft />
      </Button>
      <TwoToneIcon {...recordGlyphs[r.kind]} />
      <Anchor href="#/services">Service catalog</Anchor>
      {!r.service && (
        <>
          {' '}
          /{' '}
          <Anchor className="clip" href={'#/services/' + id}>
            {service.title}
          </Anchor>
        </>
      )}
      / <span className="clip">{r.title}</span>
      <Button variant="pill" className="end" onClick={() => edit(r)}>
        <Pencil />
        Edit {names[r.kind]}
      </Button>
    </header>
  )
  if (r.service)
    return (
      <>
        {header}
        <ServiceWorkspace {...props} c={c} service={{ ...r, service: r.service }} />
      </>
    )
  const releases = c.deployments.filter(
    (x) =>
      x.id === i?.causedBy || (x.deployment.fixes === r.id && x.deployment.outcome !== 'Pipeline failed'),
  )
  const incidents = c.incidents.filter(
    (x) => (x.id === d?.fixes && d?.outcome !== 'Pipeline failed') || x.incident.causedBy === r.id,
  )
  const linkedTasks = items.filter((x) => x.kind === 'issue' && x.sourceId === r.id)
  const at = Math.max(Math.floor(now.getTime() / 60000) * 60000, event?.at ?? 0)
  const context = { serviceId: id, at, environment: event?.environment ?? ('Production' as const) }
  const connection = (key: string) => (
    <Button variant="quiet" onClick={() => open(c.byId.get(key)!)}>
      {c.name(key)}
    </Button>
  )
  const link = (url: string, label: string) => (
    <Anchor className="pill" href={url} target="_blank" rel="noreferrer">
      {label}
      <ArrowUpRight />
    </Anchor>
  )
  const restoration = d && failure(r as Release, c).restored
  async function resolve() {
    fail('')
    wait(true)
    try {
      await save({ ...r, incident: { ...i!, resolvedAt: i!.resolvedAt ? undefined : at } })
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      {header}
      <div className="scroll" tabIndex={-1}>
        <motion.div {...reveal} className="ops em-content">
          <div className="line ops-line">
            <h1>{r.title}</h1>
            <Status label={state(r, c)} />
            {i && (
              <Button variant="primary" className="end" disabled={busy} onClick={resolve}>
                {i.resolvedAt ? 'Reopen incident' : 'Resolve incident'}
              </Button>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          <Panel className="ops-block">
            <dl className={d ? 'release-meta' : undefined}>
              {event && (
                <>
                  <div>
                    <dt>Service</dt>
                    <dd>{connection(id)}</dd>
                  </div>
                  <div>
                    <dt>Environment</dt>
                    <dd>{event.environment}</dd>
                  </div>
                </>
              )}
              <div>
                <dt>Team</dt>
                <dd>{c.team(r)}</dd>
              </div>
              <div>
                <dt>Owner</dt>
                <dd>{r.owner ? connection(r.owner) : 'Unassigned'}</dd>
              </div>
              {r.projectId && (
                <div>
                  <dt>Project</dt>
                  <dd>{connection(r.projectId)}</dd>
                </div>
              )}
              {d && (
                <>
                  <div>
                    <dt>Revision</dt>
                    <dd>{d.revision ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Outcome</dt>
                    <dd>{d.at > c.now ? 'Upcoming' : d.outcome}</dd>
                  </div>
                  <div>
                    <dt>Committed</dt>
                    <dd>{d.committedAt ? timestamp(d.committedAt) : '—'}</dd>
                  </div>
                  <div>
                    <dt>
                      {d.at > c.now
                        ? 'Scheduled'
                        : d.outcome === 'Pipeline failed'
                          ? 'Attempted'
                          : 'Deployed'}
                    </dt>
                    <dd>{timestamp(d.at)}</dd>
                  </div>
                  {restoration && (
                    <div>
                      <dt>Restored</dt>
                      <dd>
                        {timestamp(restoration)} · {duration(restoration - d.at)}
                      </dd>
                    </div>
                  )}
                  {d.fixes && d.outcome !== 'Pipeline failed' && (
                    <div>
                      <dt>Remediates</dt>
                      <dd>{connection(d.fixes)}</dd>
                    </div>
                  )}
                </>
              )}
              {i && (
                <>
                  <div>
                    <dt>Severity</dt>
                    <dd>{i.severity}</dd>
                  </div>
                  <div>
                    <dt>Started</dt>
                    <dd>{timestamp(i.at)}</dd>
                  </div>
                  <div>
                    <dt>Resolved</dt>
                    <dd>{i.resolvedAt ? timestamp(i.resolvedAt) : 'Ongoing'}</dd>
                  </div>
                  <div>
                    <dt>Duration</dt>
                    <dd>{duration(Math.max(0, (i.resolvedAt ?? now.getTime()) - i.at))}</dd>
                  </div>
                  {i.causedBy && (
                    <div>
                      <dt>Caused by</dt>
                      <dd>{connection(i.causedBy)}</dd>
                    </div>
                  )}
                </>
              )}
            </dl>
            {r.body && <p className="ops-body">{r.body}</p>}
            <div className="line ops-line">
              {service.service?.repository && link(service.service.repository, 'Repository')}
              {service.service?.runbook && link(service.service.runbook, 'Runbook')}
              {event?.url && link(event.url, 'Source')}
              {i && (
                <Button
                  variant="pill"
                  onClick={() =>
                    create('deployment', {
                      projectId: service.projectId,
                      deployment: { ...context, outcome: 'Deployed', fixes: r.id },
                    })
                  }
                >
                  <TwoToneIcon {...workspaceGlyphs.deployments} size={16} />
                  Record remediation
                </Button>
              )}
              {d && d.at <= c.now && d.outcome !== 'Pipeline failed' && (
                <Button
                  variant="pill"
                  onClick={() =>
                    create('incident', {
                      projectId: service.projectId,
                      incident: { ...context, severity: 'SEV2', causedBy: r.id },
                    })
                  }
                >
                  <TwoToneIcon {...workspaceGlyphs.incidents} size={16} />
                  Report incident
                </Button>
              )}
              {i && (
                <Button
                  variant="pill"
                  onClick={() =>
                    create('issue', {
                      title: 'Follow up on ' + r.title,
                      sourceId: r.id,
                      projectId: r.projectId || service.projectId,
                    })
                  }
                >
                  <Plus />
                  Follow-up task
                </Button>
              )}
            </div>
          </Panel>
          {i && <Investigation items={items} focus={r} now={c.now} />}
          {d && <ReleaseTimeline row={r as Release} {...{ c, open, items, service }} />}
          {linkedTasks.length > 0 && (
            <Panel className="ops-block">
              <h2>Follow-up tasks</h2>
              {linkedTasks.map((t) => (
                <div className="line" key={t.id}>
                  {connection(t.id)}
                  <small>{t.status}</small>
                </div>
              ))}
            </Panel>
          )}
          {!!incidents.length && (
            <>
              <h2>
                Incidents <small>{incidents.length}</small>
              </h2>
              <Rows page="incidents" rows={incidents} c={c} open={open} />
            </>
          )}
          {!!releases.length && (
            <>
              <h2>
                Deployments <small>{releases.length}</small>
              </h2>
              <Rows page="deployments" rows={releases} c={c} open={open} />
            </>
          )}
          {children}
        </motion.div>
      </div>
    </>
  )
}
