import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import {
  Button,
  EmptyState,
  Panel,
  Initials,
  Pill,
  ProgressBar,
  DataTable,
} from '../../design-system/primitives'
import { ProcessSankey } from '../../design-system/home/ProcessSankey'
import { hiringFlow } from './pipeline'
import { interviewPlan } from './model'
import { stageIcons } from './HiringPipeline'
import { active, current, type Candidate, type Position } from './model'
import { capacity, insights, needsFollowUp, type Session } from './queries'
import { CandidateTable, shortDate, type Open } from './Tables'

type Data = { rows: Candidate[]; sessions: Session[] }
type Props = Data & {
  jobs: Position[]
  positions: Position[]
  open: Open
  today: string
  view: (tab: 'Open positions' | 'Candidates' | 'Interviews', filterBy: string) => void
}
export function Overview({ rows, sessions, jobs, positions, open, today, view }: Props) {
  const upcoming = sessions.filter((s) => s.status === 'Upcoming')
  const pending = sessions.filter((s) => s.status === 'Feedback due')
  const follow = rows
    .filter((r) => needsFollowUp(r, today))
    .sort((a, b) => a.candidate.followUp.localeCompare(b.candidate.followUp))
  const seats = jobs.reduce((n, j) => n + (j.position.state === 'Open' ? capacity(j, rows).remaining : 0), 0)
  const tiles = [
    ['Open seats', seats, 'Open positions', ''],
    ['Active candidates', rows.filter(active).length, 'Candidates', 'Active'],
    ['Upcoming interviews', upcoming.length, 'Interviews', 'Upcoming'],
    ['Offers', rows.filter((r) => current(r).stage === 'Offer').length, 'Candidates', 'Offer'],
  ] as const
  return (
    <>
      <div className="hi-stats">
        {tiles.map(([label, n, tab, filterBy]) => (
          <Button key={label} onClick={() => view(tab, filterBy)}>
            <small className="line">
              {label}
              <ArrowUpRight />
            </small>
            <strong>{n}</strong>
          </Button>
        ))}
      </div>
      <div className="hi-pair">
        <Panel className="hi-block">
          <div className="line hi-heading">
            <TwoToneIcon {...workspaceGlyphs.time} size="auto" />
            <h2>Needs attention</h2>
            <small>{pending.length + follow.length}</small>
          </div>
          {pending.map(({ person: r, interview: i, index }) => (
            <Button
              className="line hi-row"
              key={r.id + ':' + index}
              onClick={() => open(r, 'Interviews', index)}
            >
              <Initials name={r.title} />
              <span>
                {r.title}
                <small>
                  {i.round} · {i.interviewer}
                </small>
              </span>
              <span className="end">
                <Pill tone="warning">Feedback due</Pill>
              </span>
            </Button>
          ))}
          {follow.map((r) => (
            <Button key={r.id} className="line hi-row" onClick={() => open(r, 'Profile')}>
              <Initials name={r.title} />
              <span>
                {r.title}
                <small>{r.candidate.next || 'Follow up'}</small>
              </span>
              <span className="end">
                <Pill tone={r.candidate.followUp === today ? 'accent' : 'warning'}>
                  {r.candidate.followUp === today ? 'Today' : shortDate(r.candidate.followUp)}
                </Pill>
              </span>
            </Button>
          ))}
          {!pending.length && !follow.length && (
            <EmptyState variant="compact">No outstanding feedback or follow-ups.</EmptyState>
          )}
        </Panel>
        <Panel className="hi-block">
          <div className="line hi-heading">
            <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
            <h2>Upcoming interviews</h2>
            <Button variant="quiet" className="end" onClick={() => view('Interviews', 'All interviews')}>
              View all
              <ArrowUpRight />
            </Button>
          </div>
          {upcoming.slice(0, 5).map(({ person: r, interview: i, index }) => (
            <Button
              key={r.id + ':' + index}
              className="line hi-row"
              onClick={() => open(r, 'Interviews', index)}
            >
              <Initials name={r.title} />
              <span>
                {r.title}
                <small>
                  {i.round} · {i.interviewer}
                </small>
              </span>
              <span className="end">
                {i.day === today ? 'Today' : shortDate(i.day)} · {i.time}
              </span>
            </Button>
          ))}
          {!upcoming.length && <EmptyState variant="compact">No upcoming interviews.</EmptyState>}
        </Panel>
      </div>
    </>
  )
}

const fmt = (n: number | null, unit: string) => (n === null ? '—' : Number(n.toFixed(1)) + unit)
export function Insights({
  examples,
  rows,
  sessions,
  position,
  positions,
  open,
  today,
}: Data & { examples?: boolean; position?: Position; positions: Position[]; open: Open; today: string }) {
  const [selection, select] = useState('')
  const layout = hiringFlow(rows, positions, position)
  const group = layout.groups.find((g) => g.key === selection)
  const plan = interviewPlan(position)
  const data = insights(rows, sessions)
  if (!rows.length) return <EmptyState>Add a candidate to start tracking hiring metrics.</EmptyState>
  return (
    <>
      <div className="hi-stats">
        {[
          ['Avg. time to hire', fmt(data.time, 'd')],
          ['Offer acceptance', fmt(data.acceptance, '%')],
          ['Interview time', fmt(data.hours, 'h')],
          ['Avg. feedback time', fmt(data.feedback, 'h')],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <small>
        All time · Hiring time starts at sourcing. Acceptance counts accepted and declined offers. Interview
        time uses elapsed, non-canceled sessions. Feedback time starts at the scheduled end.
      </small>
      <Panel className="hi-block">
        <div className="line hi-heading">
          <h2>Candidate flow</h2>
          <small>{rows.length} candidates</small>
          {group && (
            <Button className="end" variant="pill" onClick={() => select('')}>
              Clear selection
            </Button>
          )}
        </div>
        <ProcessSankey
          label="Candidate flow"
          layout={layout}
          selected={selection}
          onSelect={select}
          icons={[
            <TwoToneIcon {...workspaceGlyphs.candidate} size="auto" />,
            <TwoToneIcon {...workspaceGlyphs.file} size="auto" />,
            ...plan.map((r) => <TwoToneIcon key={r.round} {...stageIcons[r.round]} size="auto" />),
            <TwoToneIcon {...workspaceGlyphs.mail} size="auto" />,
            <TwoToneIcon {...workspaceGlyphs.delegation} size="auto" />,
          ]}
          captions={layout.main.map((g) => Math.round((g.ids.length / rows.length) * 100) + '% of pool')}
        />
        {group && (
          <>
            <div className="line hi-heading">
              <h2>{group.label}</h2>
              <small>{group.ids.length}</small>
            </div>
            <CandidateTable
              examples={examples}
              rows={rows.filter((r) => group.ids.includes(r.id))}
              {...{ positions, open, today }}
            />
          </>
        )}
      </Panel>
      <Panel>
        <div className="hi-heading">
          <h2>Hiring funnel</h2>
          <small>
            Each candidate counts once per stage visited, including saved CV checks. Exits include rejections,
            withdrawals and declined offers.
          </small>
        </div>
        <DataTable label="Hiring funnel" columns={['Stage', 'Reached', 'Share of pool', 'Current', 'Exits']}>
          {data.funnel.map((s) => (
            <tr key={s.stage}>
              <th scope="row">{s.stage}</th>
              <td data-label="Reached">{s.reached}</td>
              <td data-label="Share">
                <ProgressBar label={s.stage} value={(s.reached * 100) / rows.length} />
              </td>
              <td data-label="Current">{s.here}</td>
              <td data-label="Exits">{s.exits}</td>
            </tr>
          ))}
        </DataTable>
      </Panel>
      <div className="hi-pair">
        <Panel>
          <h2 className="hi-heading">Source effectiveness</h2>
          <DataTable label="Source effectiveness" columns={['Source', 'Candidates', 'Hires']}>
            {data.sources.map((s) => (
              <tr key={s.source}>
                <th scope="row">{s.source}</th>
                <td data-label="Candidates">{s.count}</td>
                <td data-label="Hires">{s.hires}</td>
              </tr>
            ))}
          </DataTable>
        </Panel>
        <Panel>
          <h2 className="hi-heading">Interview workload</h2>
          {data.workload.length ? (
            <DataTable label="Interview workload" columns={['Interviewer', 'Time']}>
              {data.workload.map(([who, minutes]) => (
                <tr key={who}>
                  <th scope="row">{who}</th>
                  <td data-label="Time">{fmt(minutes / 60, 'h')}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <EmptyState variant="compact">No completed interviews.</EmptyState>
          )}
        </Panel>
      </div>
    </>
  )
}
