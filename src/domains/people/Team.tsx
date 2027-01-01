import { useReadingView } from '../../readingView'
import { useViewMotion } from '../../design-system/useViewMotion'
import { useView } from '../../design-system/Views'
import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import {
  Anchor,
  Button,
  DataTable,
  Panel,
  Switcher,
  EmptyState,
  SearchField,
} from '../../design-system/primitives'
import type { SummaryProps } from '../contracts'
import { matchesMember, teamRoster, type Member } from './roster'
import type { RecordItem } from '../../workspace'
import { DaysOffDialog } from './DaysOff'
import { MemberRow } from './MemberRow'
import { TeamIntelligence } from './intelligence/TeamIntelligence'
import './team.css'

const tabs = ['All members', 'No 1:1 scheduled', 'Off today'] as const
const tabIcons = {
  'All members': workspaceGlyphs.team,
  'No 1:1 scheduled': workspaceGlyphs.unscheduled,
  'Off today': workspaceGlyphs.away,
}
type Tab = (typeof tabs)[number]
type Props = SummaryProps & { now: Date; save: (person: RecordItem) => Promise<void> }

export type PeopleAttention = { hiring: number; onboarding: number; offboarding: number }

export function Team({
  insights,
  attention,
  ...props
}: Props & {
  insights: boolean
  attention?: PeopleAttention
}) {
  useReadingView(insights ? { page: 'team', layout: 'Insights' } : undefined)
  if (insights) return <TeamIntelligence {...props} />
  return (
    <>
      {attention && attention.hiring + attention.onboarding + attention.offboarding > 0 && (
        <div className="line pt-tools">
          <small>Needs attention</small>
          {attention.hiring > 0 && (
            <Anchor className="pill" href="#/hiring?view=overview">
              {attention.hiring} hiring follow-up{attention.hiring === 1 ? '' : 's'}
            </Anchor>
          )}
          {attention.onboarding > 0 && (
            <Anchor className="pill" href="#/onboarding">
              {attention.onboarding} onboarding
            </Anchor>
          )}
          {attention.offboarding > 0 && (
            <Anchor className="pill" href="#/offboarding">
              {attention.offboarding} offboarding
            </Anchor>
          )}
        </div>
      )}
      <Directory {...props} />
    </>
  )
}

function Directory({ items, now, today, open, go, create, save }: Props) {
  const [query, search] = useState('')
  const [tab, filter] = useState<Tab>('All members')
  const [person, manage] = useState<RecordItem>()
  const surface = useViewMotion(tab)
  const team = useMemo(() => teamRoster(items, now), [items, now])
  const inTab = (m: Member, name: Tab) =>
    name === 'Off today' ? m.offToday : name === 'No 1:1 scheduled' ? !m.next : true
  const matched = team.filter((m) => inTab(m, tab) && matchesMember(m, query))
  const view = useView(
    matched,
    [
      { label: 'Role', read: (m) => m.person.role ?? '' },
      { label: 'Next 1:1', read: (m) => (m.next ? 'Scheduled' : 'Unscheduled') },
      { label: 'Active work', read: (m) => String(m.work.length) },
      { label: 'Overdue', read: (m) => String(m.overdue.length) },
      { label: 'Done · 30d', read: (m) => String(m.done.length) },
      {
        label: 'Days off',
        read: (m) => (m.offToday ? 'Off today' : m.timeOff ? 'Upcoming' : 'None planned'),
      },
      { label: 'Name', read: (m) => m.person.title },
      { label: 'Projects', multiple: true, read: (m) => m.owned.map((p) => p.title) },
    ],
    { choices: team },
  )
  const visible = view.rows
  useReadingView({
    page: 'team',
    layout: 'Directory',
    rows: visible.map((m) => m.person),
    filters: [tab, query && 'Search: ' + query, ...view.viewFilters].filter(Boolean),
  })
  const matching = view.match(team).filter((m) => matchesMember(m, query))
  if (!team.length)
    return (
      <EmptyState>
        <h2>Add your first team member</h2>
        <Button variant="primary" onClick={() => create('person')}>
          <Plus />
          New team member
        </Button>
      </EmptyState>
    )
  return (
    <Panel className="pt-team" aria-label="Team overview">
      <div className="line pt-tools">
        <Switcher
          fit
          className="ds-stack-icons"
          label="Team members"
          options={tabs}
          value={tab}
          icon={(name) => <TwoToneIcon {...tabIcons[name]} size={16} />}
          count={(name) => matching.filter((m) => inTab(m, name)).length}
          onChange={filter}
        />
        <SearchField
          label="Search team"
          value={query}
          onChange={(e) => search(e.target.value)}
          className="end"
        />
      </div>
      {view.tools}
      {view.wrap(
        <div ref={surface}>
          {visible.length ? (
            view.grouped((groupRows) => (
              <DataTable
                label="Team members"
                columns={['Member', 'Ownership', 'Work', 'Next 1:1', 'Days off']}
              >
                {groupRows.map((member) => (
                  <MemberRow key={member.person.id} {...{ member, open, go, today, manage }} />
                ))}
              </DataTable>
            ))
          ) : (
            <EmptyState>
              <h2>
                {tab === 'No 1:1 scheduled' && matching.length > 0
                  ? 'Everyone has a 1:1 scheduled'
                  : tab === 'Off today' && matching.length
                    ? 'No one is off today'
                    : 'No matching team members'}
              </h2>
              <Button
                variant="pill"
                onClick={() => {
                  search('')
                  view.reset()
                  filter('All members')
                }}
              >
                Show all members
              </Button>
            </EmptyState>
          )}
        </div>,
      )}
      {person && <DaysOffDialog {...{ person, today, save }} close={() => manage(undefined)} />}
    </Panel>
  )
}
