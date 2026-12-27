import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Activity, ChartNoAxesCombined, ChevronRight, Layers, Rocket, Server, Siren } from 'lucide-react'
import {
  Anchor,
  Button,
  Initials,
  MotionButton,
  Panel,
  Pill,
  Select,
  EmptyState,
  SearchField,
} from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import type { RecordItem } from '../../workspace'
import type { SummaryProps } from '../contracts'
import { example } from '../workspace/repository'
import { catalog, state, type Catalog } from './catalog'
import { environments, eventTime, serviceId, timestamp } from './domain'
import { options } from './Fields'
import { AlertFeed } from './AlertFeed'
import './operations.css'

export function Scope({
  c,
  team,
  service,
  change,
}: {
  c: Catalog
  team: string
  service: string
  change: (team: string, service: string) => void
}) {
  return (
    <>
      <Select<string>
        label="Team"
        value={team}
        options={[{ label: 'All teams', value: '' }, ...options(c.teams)]}
        onChange={(t) => change(t, '')}
      />
      <Select<string>
        label="Service"
        value={service}
        options={[
          { label: 'All services', value: '' },
          ...c.services
            .filter((s) => !team || c.team(s) === team)
            .map((s) => ({ label: s.title, value: s.id })),
        ]}
        onChange={(s) => change(team, s)}
      />
    </>
  )
}
export function Status({ label }: { label: string }) {
  const tone = [
    'Open',
    'Incident open',
    'Pipeline failed',
    'Needs attention',
    'Intervention required',
  ].includes(label)
    ? 'negative'
    : ['Rolled back', 'Linked failure'].includes(label)
      ? 'warning'
      : ['Deployed', 'Resolved', 'No open incidents'].includes(label)
        ? 'positive'
        : 'neutral'
  return <Pill tone={tone}>{label}</Pill>
}
const headings = {
  services: ['Service', 'Team', 'Owner', 'Tier', 'Last production deploy', 'Production incidents'],
  deployments: ['Release', 'Service', 'Environment', 'Revision', 'Deployed / attempted', 'Outcome'],
  incidents: ['Incident', 'Service', 'Environment', 'Severity', 'Started', 'Status'],
}
type List = keyof typeof headings
const icons = { services: Server, deployments: Rocket, incidents: Siren }
export function Rows({
  rows,
  page,
  c,
  open,
}: {
  rows: RecordItem[]
  page: List
  c: Catalog
  open: SummaryProps['open']
}) {
  const { interactive, update } = useControlMotion()
  const Icon = icons[page]
  const [limit, more] = useState(30)
  if (!rows.length) return <EmptyState variant="card">No matching {page}</EmptyState>
  return (
    <Panel className="ops-list" aria-label={page}>
      <div className="ops-row ops-head">
        {headings[page].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
      <motion.div key={page + rows[0].id} {...update}>
        {rows.slice(0, limit).map((r) => {
          const { service: s, deployment: d, incident: i } = r
          const latest = c.latest.get(r.id)
          const owner = c.name(r.owner)
          return (
            <MotionButton {...interactive} className="ops-row" key={r.id} onClick={() => open(r)}>
              <span className="line">
                <Icon />
                <strong className="clip">{r.title}</strong>
              </span>
              {s ? (
                <>
                  <span className="clip">{s.teamName}</span>
                  <span className="line">
                    {owner && <Initials name={owner} />}
                    <span className="clip">{owner ?? 'Unassigned'}</span>
                  </span>
                  <span>{s.tier}</span>
                  <span className="clip">{latest ? timestamp(eventTime(latest)) : '—'}</span>
                </>
              ) : (
                <>
                  <span className="clip">{c.name(serviceId(r))}</span>
                  <span>{(d ?? i)?.environment}</span>
                  <span>
                    {i ? (
                      <Pill
                        tone={
                          i.severity === 'SEV1' ? 'negative' : i.severity === 'SEV2' ? 'warning' : 'neutral'
                        }
                      >
                        {i.severity}
                      </Pill>
                    ) : (
                      <code>{d?.revision?.slice(0, 9) ?? '—'}</code>
                    )}
                  </span>
                  <span>{timestamp(eventTime(r))}</span>
                </>
              )}
              <span>
                <Status label={state(r, c)} />
              </span>
              <ChevronRight />
            </MotionButton>
          )
        })}
      </motion.div>
      {limit < rows.length && (
        <Button variant="quiet" onClick={() => more(limit + 30)}>
          Show more · {rows.length - limit} remaining
        </Button>
      )}
    </Panel>
  )
}
type Props = SummaryProps & { loadSamples: () => Promise<void> }
export function Operations({ items, page: route, open, create, loadSamples }: Props) {
  const c = useMemo(() => catalog(items), [items])
  const [query, search] = useState('')
  const [team, setTeam] = useState('')
  const [service, setService] = useState('')
  const [filter, select] = useState('')
  const [environment, scope] = useState('')
  const [loading, wait] = useState(false)
  const [error, fail] = useState('')
  const page = route as List
  const source = c[page]
  const states = Array.from(new Set(source.map((r) => state(r, c))))
  const rows = source.filter(
    (r) =>
      (!team || team === c.team(r)) &&
      (!service || serviceId(r) === service) &&
      (!environment || (r.incident ?? r.deployment)?.environment === environment) &&
      (!filter || filter === state(r, c)) &&
      [
        r.title,
        r.body,
        r.service?.tier,
        c.team(r),
        c.name(r.owner),
        c.name(serviceId(r)),
        r.deployment?.revision,
        r.incident?.severity,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const { reveal } = useControlMotion()
  const active = c.incidents.filter((r) => !r.incident.resolvedAt)
  const highlighted = rows.find((r) => r.incident && !r.incident.resolvedAt)
  const production = c.deployments.filter(
    (r) => r.deployment.environment === 'Production' && r.deployment.outcome !== 'Pipeline failed',
  )
  const title = page === 'services' ? 'Service catalog' : page === 'deployments' ? 'Deployments' : 'Incidents'
  const subtitle =
    page === 'services'
      ? c.teams.length +
        (c.teams.length === 1 ? ' team · ' : ' teams · ') +
        c.open.size +
        (c.open.size === 1 ? ' service' : ' services') +
        ' with open production incidents'
      : page === 'deployments'
        ? production.length +
          (production.length === 1 ? ' production release · ' : ' production releases · ') +
          c.services.length +
          (c.services.length === 1 ? ' service' : ' services')
        : active.length + ' open · ' + (c.incidents.length - active.length) + ' resolved'
  const Icon = icons[page]
  return (
    <motion.div className="ops" {...reveal}>
      <div className="line ops-line">
        <div>
          <h1>
            {title} <small>{source.length}</small>
          </h1>
          <p>{subtitle}</p>
        </div>
        <Anchor className="pill end" href="#/metrics?view=dora">
          <ChartNoAxesCombined />
          DORA metrics
        </Anchor>
      </div>
      {!c.services.length ? (
        <EmptyState variant="card">
          <Layers />
          <h2>Register your first service</h2>
          <p>Add its team and owner, then track releases and incidents here.</p>
          <div className="line">
            <Button variant="primary" onClick={() => create('service')}>
              Add service
            </Button>
            {example ? (
              <Button
                variant="pill"
                disabled={loading}
                onClick={async () => {
                  wait(true)
                  try {
                    await loadSamples()
                  } catch (e) {
                    fail((e as Error).message)
                  } finally {
                    wait(false)
                  }
                }}
              >
                {loading ? 'Loading…' : 'Load example services'}
              </Button>
            ) : (
              <Anchor className="pill" href="/?example#/services">
                Explore example
              </Anchor>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
        </EmptyState>
      ) : (
        <>
          {page === 'incidents' && <AlertFeed items={items} create={create} />}
          {page === 'incidents' && highlighted?.incident && (
            <Button className="line ops-alert" onClick={() => open(highlighted)}>
              <Activity />
              {highlighted.incident.severity} · {highlighted.title}
              <span className="end">Started {timestamp(highlighted.incident.at)}</span>
              <ChevronRight />
            </Button>
          )}
          <div className="line ops-line ops-filters">
            <SearchField
              label={'Search ' + page}
              placeholder={'Search ' + page + '…'}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {page === 'services' ? (
              <Select<string>
                label="Team"
                value={team}
                options={[{ label: 'All teams', value: '' }, ...options(c.teams)]}
                onChange={setTeam}
              />
            ) : (
              <>
                <Scope
                  c={c}
                  team={team}
                  service={service}
                  change={(t, s) => {
                    setTeam(t)
                    setService(s)
                  }}
                />
                <Select<string>
                  label="Environment"
                  value={environment}
                  options={[{ label: 'All environments', value: '' }, ...options(environments)]}
                  onChange={scope}
                />
              </>
            )}
            <Select<string>
              label="Status"
              value={filter}
              options={[{ label: 'All statuses', value: '' }, ...options(states)]}
              onChange={select}
            />
            {(filter || query || team || service || environment) && (
              <Button
                variant="quiet"
                onClick={() => {
                  search('')
                  setTeam('')
                  setService('')
                  select('')
                  scope('')
                }}
              >
                Clear
              </Button>
            )}
          </div>
          {source.length ? (
            <Rows {...{ page, rows, c, open }} />
          ) : (
            <EmptyState variant="card">
              <Icon />
              <h2>No {page} recorded</h2>
              <Button variant="pill" onClick={() => create(page === 'incidents' ? 'incident' : 'deployment')}>
                Record {page === 'incidents' ? 'incident' : 'deployment'}
              </Button>
            </EmptyState>
          )}
        </>
      )}
    </motion.div>
  )
}
