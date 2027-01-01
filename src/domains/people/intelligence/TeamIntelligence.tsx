import { LoadingIndicator } from '../../../design-system/primitives'
import { useMemo, useState } from 'react'
import { Network3D } from '../../../design-system/spatial'
import {
  Button,
  Collapse,
  Panel,
  SankeyChart,
  flowSelection,
  Switcher,
  useViewMotion,
} from '../../../design-system'
import type { SummaryProps } from '../../contracts'
import { Drilldown, useDrilldown } from '../../insights/Drilldown'
import { example } from '../../workspace/repository'
import { memberPath } from '../memberRoutes'
import { range, teamActivity } from './contributions'
import { pullSource } from './evidence'
import { contributionFlow } from './flow'
import { Period, Sources, sampling } from './Sources'
import { CollaborationPlot } from './CollaborationPlot'
import { useHistory } from './useHistory'
import './intelligence.css'

export function TeamIntelligence(view: SummaryProps) {
  const { today, items, go } = view
  const [days, set] = useState(30)
  const period = range(today, days)
  const { enabled, status, pulls } = useHistory(today)
  const [format, show] = useState('Flow')
  const surface = useViewMotion(format === 'Flow' ? 0 : 1)
  const { rows, layout, breakdown } = useMemo(
    () => contributionFlow(items, range(today, days)),
    [items, today, days],
  )
  const { selection, select, close } = useDrilldown(period.from)
  const selected =
    format === 'Flow' ? flowSelection(layout, selection) : breakdown.find((g) => g.key === selection)
  const ids = new Set(selected?.ids)
  const activity = useMemo(() => teamActivity(items, pulls, range(today, days)), [items, pulls, today, days])
  const people = items.filter((r) => r.kind === 'person')
  return (
    <div className="pi-view">
      <Period value={days} set={set} period={period} />
      <Panel className="pane pi-card" aria-label="Contribution flow">
        <div className="line pi-tools">
          <h2>Contribution flow</h2>
          <Switcher
            className="end"
            fit
            label="Contribution view"
            value={format}
            options={['Flow', 'By project']}
            onChange={(v) => {
              show(v)
              select('')
            }}
          />
        </div>
        <small>
          {rows.length} completed tasks with one identified owner. Outcomes show completion against the due
          date.
        </small>
        <Collapse open={!!rows.length} resize duration={0.22}>
          <div ref={surface}>
            {format === 'By project' ? (
              <div className="pi-projects">
                <div>
                  <small>Project</small>
                  <small>Contributors</small>
                  <small>Tasks</small>
                </div>
                {breakdown.map((g) => (
                  <Button
                    key={g.key}
                    aria-pressed={selected === g}
                    onClick={() => select(selected === g ? '' : g.key)}
                  >
                    <span>{g.label}</span>
                    <small>{g.contributors.join(', ')}</small>
                    <strong>{g.ids.length}</strong>
                  </Button>
                ))}
              </div>
            ) : (
              <SankeyChart
                label="Contribution flow"
                headings={['Engineer', 'Project', 'Category', 'Outcome']}
                layout={layout}
                selected={selection}
                onSelect={select}
              />
            )}
          </div>
        </Collapse>
        <Drilldown
          inline
          view={view}
          title={selected?.label}
          rows={rows.filter((r) => ids.has(r.id))}
          close={close}
          completionDetails
        />
      </Panel>
      <Panel className="pane pi-card">
        <div className="line pi-tools">
          <h2>GitHub coverage</h2>
          {status ? <small>{status}</small> : <LoadingIndicator label="Loading GitHub" />}
          {!example && (
            <Button variant="quiet" className="end" onClick={() => go('integrations')}>
              Integrations
            </Button>
          )}
        </div>
        <small>Open a member’s insights to link or change an account. {enabled && sampling}</small>
        <div className="line pi-tools">
          {people.map((p) => (
            <Button key={p.id} variant="pill" onClick={() => go(memberPath(p.id, 'Insights'))}>
              {p.title} · {p.githubId ? 'Linked' : 'Unlinked'}
            </Button>
          ))}
        </div>
      </Panel>
      {enabled && <Collaboration key={period.from} activity={activity} view={view} />}
    </div>
  )
}

function Collaboration({
  activity,
  view,
}: {
  activity: ReturnType<typeof teamActivity>
  view: SummaryProps
}) {
  const { edges, people, repos, reviews } = activity
  const ids = new Set(edges.flatMap((e) => [e.from, e.to]))
  const names = new Map(people.map((p) => [p.id, p.title]))
  const nodes = people
    .filter((p) => ids.has(p.id))
    .map((p) => ({ id: p.id, label: p.title, open: () => view.go(memberPath(p.id, 'Insights')) }))
  const links = edges.map((edge) => ({
    key: JSON.stringify([edge.from, edge.to]),
    title: names.get(edge.from) + ' → ' + names.get(edge.to),
    rows: edge.rows,
  }))
  const cells = repos.flatMap(({ repo, rows, cells, unmapped }) => [
    ...cells.map(({ person, rows: prs }) => ({
      key: JSON.stringify([repo, person.id]),
      title: repo + ' · ' + person.title,
      rows: prs,
      total: rows.length,
    })),
    { key: JSON.stringify([repo, null]), title: repo + ' · Unmapped', rows: unmapped, total: rows.length },
  ])
  const { selection, select, close } = useDrilldown()
  const link = links.find((r) => r.key === selection)
  const cell = cells.find((r) => r.key === selection)
  const pick = (key: string) => (key === selection ? close() : select(key))
  return (
    <>
      <CollaborationPlot activity={activity} view={view} />
      <Panel className="pane pi-card" aria-label="Collaboration network">
        <h2>Collaboration network</h2>
        <small>
          Reviewer → author · {links.reduce((n, l) => n + l.rows.length, 0)} of {reviews} reviewer and PR
          pairs have both accounts linked. Repeat reviews count once per PR.
        </small>
        {links.length ? (
          <>
            <Network3D
              label="Review connections"
              nodes={nodes}
              edges={edges.map(({ from, to }) => ({ from, to }))}
            />
            <div className="line pi-tools">
              {links.map((r) => (
                <Button key={r.key} variant="pill" aria-pressed={r === link} onClick={() => pick(r.key)}>
                  {r.title} · {r.rows.length}
                </Button>
              ))}
            </div>
          </>
        ) : (
          <small>No linked review pairs in this period.</small>
        )}
        {link && (
          <Sources
            title={link.title}
            rows={link.rows.map(({ pr, at }) => pullSource(pr, at, true))}
            open={view.open}
            close={close}
            example={example}
          />
        )}
      </Panel>
      <Panel className="pane pi-card" aria-label="Knowledge heatmap">
        <h2>Knowledge heatmap</h2>
        <small>
          Share of observed merges by author. A single author can suggest an area for pairing. Authorship
          alone cannot establish expertise.
        </small>
        {!repos.length ? (
          <small>No observed merges in this period.</small>
        ) : (
          <div className="pi-scroll">
            <div
              className="pi-heat"
              style={{
                gridTemplateColumns:
                  'minmax(var(--pi-repo-width,158px),1.6fr) repeat(' +
                  (people.length + 1) +
                  ',minmax(var(--pi-member-width,104px),1fr))',
              }}
            >
              <small>Repository / service</small>
              {people.map((p) => (
                <small key={p.id}>{p.title}</small>
              ))}
              <small>Unmapped</small>
              {repos.map(({ repo, services, authors, rows }, i) => (
                <div className="pi-heat-row" key={repo}>
                  <span>
                    {repo}
                    <small>
                      {services.length ? services.map((r) => r.title).join(', ') + ' · ' : ''}
                      {authors} {authors === 1 ? 'author' : 'authors'} · {rows.length} merged
                    </small>
                  </span>
                  {cells.slice(i * (people.length + 1), (i + 1) * (people.length + 1)).map((c) => {
                    const count = c.rows.length,
                      share = Math.round((count * 100) / c.total)
                    return (
                      <Button
                        key={c.key}
                        aria-label={c.title + ', ' + count + ' of ' + c.total}
                        disabled={!count}
                        aria-pressed={cell === c}
                        onClick={() => pick(c.key)}
                        style={{
                          background:
                            'color-mix(in srgb,var(--accent-icon) ' + (4 + share * 0.46) + '%, transparent)',
                        }}
                      >
                        {count ? count + ' · ' + share + '%' : '—'}
                      </Button>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
        {cell && (
          <Sources
            title={cell.title}
            rows={cell.rows.map((pr) => pullSource(pr))}
            open={view.open}
            close={close}
            example={example}
          />
        )}
      </Panel>
    </>
  )
}
