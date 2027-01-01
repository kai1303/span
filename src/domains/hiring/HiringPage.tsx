import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { PipelineSettings, type Setting } from './PipelineSettings'
import { Plus, BriefcaseBusiness, ChevronDown } from 'lucide-react'
import {
  LoadingIndicator,
  Button,
  Dropdown,
  Tooltip,
  Panel,
  Switcher,
  Select,
  SearchField,
  EmptyState,
  Notice,
  toast,
} from '../../design-system/primitives'
import { useViewMotion } from '../../design-system/useViewMotion'
import type { RecordItem } from '../../workspace'
import {
  active,
  current,
  newPosition,
  newCandidate,
  sources,
  stages,
  type Candidate,
  type Position,
} from './model'
import { capacity, schedule } from './queries'
import { CandidateTable, InterviewTable, PositionTable, type Open } from './Tables'
import { Overview, Insights } from './Overview'
import { CandidateDialog, PositionDialog, type Section } from './Dialogs'
import type { ScreenAgent } from './screening'
import { sampleCv } from './sample'
import { HiringPipeline } from './HiringPipeline'
import { Sourcing } from './Sourcing'
import './hiring.css'

const views = {
  pipeline: 'Pipeline',
  positions: 'Open positions',
  candidates: 'Candidates',
  interviews: 'Interviews',
  insights: 'Insights',
  overview: 'Overview',
} as const
type Tab = (typeof views)[keyof typeof views]
const primary: Tab[] = ['Pipeline', 'Candidates', 'Interviews']
const secondary: Tab[] = ['Open positions', 'Overview', 'Insights']
const icons = {
  Pipeline: workspaceGlyphs.board,
  Candidates: workspaceGlyphs.team,
  Interviews: workspaceGlyphs.conversation,
  'Open positions': workspaceGlyphs.hiring,
  Overview: workspaceGlyphs.overview,
  Insights: workspaceGlyphs.teamInsights,
}
function viewOption(value: Tab) {
  return { value, label: value, icon: <TwoToneIcon {...icons[value]} size="auto" /> }
}
const moreViews = secondary.map(viewOption)
const allViews = [
  ...primary.map(viewOption),
  ...moreViews.map((option, i) => ({ ...option, divider: i === 0 })),
]
const pathFor = (tab: Tab) =>
  'hiring?view=' + Object.keys(views).find((k) => views[k as keyof typeof views] === tab)
type Props = {
  initialView?: 'rules' | 'screening' | keyof typeof views
  ask: ScreenAgent
  items: RecordItem[]
  today: string
  now: Date
  id?: string
  save: (r: RecordItem) => Promise<void>
  remove: (r: RecordItem) => Promise<void>
  go: (path: string) => void
  loadSamples?: () => Promise<void>
}
const options = (values: readonly string[]) => values.map((value) => ({ label: value, value }))

export function HiringPage({
  initialView,
  ask,
  items,
  today,
  now,
  id,
  save,
  remove,
  go,
  loadSamples,
}: Props) {
  const [returnTab, setReturnTab] = useState<Tab>('Pipeline')
  const tab: Tab = id
    ? returnTab
    : !initialView || initialView === 'rules' || initialView === 'screening'
      ? 'Pipeline'
      : views[initialView]
  const [settings, configure] = useState<{ stage: Setting; initial: Position; choices: Position[] }>()
  const [sourcing, sourceFor] = useState<Position>()
  const [draft, edit] = useState<Position | Candidate>()
  const [interview, focusRound] = useState<number>()
  const [section, show] = useState<Section>('Profile')
  const [query, search] = useState('')
  const [stage, filter] = useState('All stages')
  const [source, channel] = useState('All sources')
  const [job, select] = useState('')
  const [session, focus] = useState('All interviews')
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const surface = useViewMotion(tab)
  const mainView = primary.includes(tab)
  const positions = items.filter((r): r is Position => r.kind === 'position')
  const candidates = items.filter((r): r is Candidate => r.kind === 'candidate')
  const available = positions.filter((p) => capacity(p, candidates).available)
  const selected = positions.find((p) => p.id === job)
  const pool = job === '@pool'
  const rows = pool
    ? candidates.filter((r) => !r.candidate.positionId)
    : selected
      ? candidates.filter((r) => r.candidate.positionId === selected.id)
      : candidates
  const sessions = schedule(rows, now)
  const open: Open = (r, s = 'Profile', index) => {
    setReturnTab(tab)
    focusRound(index)
    show(s)
    go(
      r.kind === 'position'
        ? 'hiring/position/' + r.id
        : 'hiring/' +
            r.id +
            (s === 'CV screening' ? '?view=screening' : s === 'Interviews' ? '?view=interviews' : ''),
    )
  }
  function add(positionId = '') {
    show('Profile')
    edit(newCandidate(today, positionId))
  }
  function close() {
    edit(undefined)
    if (id) go(pathFor(tab))
  }
  const target = draft ?? (id ? [...positions, ...candidates].find((r) => r.id === id) : undefined)
  const actions = {
    save: async (row: RecordItem) => {
      await save(row)
      if (draft) {
        if (row.kind === 'position') view('Open positions')
        else {
          if (tab !== 'Pipeline') view('Candidates')
          if ((pool && row.candidate?.positionId) || (selected && row.candidate?.positionId !== selected.id))
            select('')
        }
      }
    },
    remove,
    close,
  }
  function view(t: Tab) {
    go(pathFor(t))
    search('')
    filter('All stages')
    channel('All sources')
    focus('All interviews')
    if (t === 'Open positions') select('')
  }
  const visible = rows.filter(
    (r) =>
      (stage === 'All stages' || (stage === 'Active' ? active(r) : stage === current(r).stage)) &&
      (source === 'All sources' || r.candidate.source === source) &&
      [
        r.title,
        r.candidate.skills,
        r.candidate.email,
        positions.find((p) => p.id === r.candidate.positionId)?.title,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  return (
    <Panel className="hire" aria-label="Hiring workspace">
      <div className="line hi-navigation">
        <div className="line hi-main-views">
          <Switcher
            fit
            label="Hiring view"
            options={primary}
            value={mainView ? tab : undefined}
            onChange={view}
          />
          <Dropdown
            className={'ds-trigger hi-more-views' + (mainView ? '' : ' is-current')}
            label={mainView ? 'More hiring views' : 'More hiring views, ' + tab}
            trigger={
              <>
                {mainView ? 'More' : tab}
                <ChevronDown aria-hidden />
              </>
            }
            options={moreViews}
            onSelect={(value) => {
              if (value !== tab) view(value)
            }}
          />
        </div>
        <Dropdown
          className="ds-trigger hi-small-views"
          label={'Hiring view, ' + tab}
          trigger={
            <>
              <span className="clip">{tab}</span>
              <ChevronDown aria-hidden />
            </>
          }
          options={allViews}
          onSelect={(value) => {
            if (value !== tab) view(value)
          }}
        />
        <div className="line end hi-create">
          <Tooltip
            variant="pill"
            className="hi-new-position"
            aria-label="New position"
            hint="New position"
            onClick={() => edit(newPosition())}
          >
            <BriefcaseBusiness />
            <span>New position</span>
          </Tooltip>
          <Button variant="primary" onClick={() => add(available.find((p) => p.id === job)?.id)}>
            <Plus />
            Add candidate
          </Button>
        </div>
      </div>
      <div ref={surface} className="hi-stack">
        {!candidates.length && !positions.length ? (
          <EmptyState>
            <TwoToneIcon {...workspaceGlyphs.hiring} size="auto" />
            <h2>Start your hiring pipeline</h2>
            <p>Open a position or add a candidate to your talent pool.</p>
            {loadSamples && (
              <Button
                aria-busy={pending}
                aria-label={pending ? 'Loading example pipeline' : undefined}
                disabled={pending}
                variant="pill"
                onClick={async () => {
                  wait(true)
                  try {
                    await loadSamples()
                    toast.success('Example pipeline loaded')
                  } catch (e) {
                    toast.error('Could not load examples')
                    fail((e as Error).message)
                  } finally {
                    wait(false)
                  }
                }}
              >
                {pending ? <LoadingIndicator /> : 'Load example pipeline'}
              </Button>
            )}
            {error && <Notice role="alert">{error}</Notice>}
          </EmptyState>
        ) : (
          <>
            {tab !== 'Open positions' && (
              <div className="line hi-tools">
                {(tab === 'Candidates' || tab === 'Pipeline') && (
                  <SearchField
                    label="Search candidates"
                    placeholder="Name, email or skill"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                )}
                <Select
                  label="Filter by position"
                  value={pool ? '@pool' : (selected?.id ?? '')}
                  options={[
                    { value: '', label: 'All positions' },
                    { value: '@pool', label: 'Talent pool' },
                    ...positions.map((p) => ({ value: p.id, label: p.title })),
                  ]}
                  onChange={select}
                />
                {tab === 'Candidates' && (
                  <>
                    <Select
                      label="Filter by stage"
                      options={options(['All stages', 'Active', ...stages])}
                      value={stage}
                      onChange={filter}
                    />
                    <Select
                      label="Filter by source"
                      options={options(['All sources', ...sources])}
                      value={source}
                      onChange={channel}
                    />
                    <small className="end">
                      {visible.length} of {rows.length} candidates
                    </small>
                  </>
                )}
                {tab === 'Pipeline' && (
                  <Select
                    label="Filter by source"
                    options={options(['All sources', ...sources])}
                    value={source}
                    onChange={channel}
                  />
                )}
                {tab === 'Interviews' && (
                  <Switcher
                    fit
                    label="Interview status"
                    options={['All interviews', 'Upcoming', 'Feedback due', 'Reviewed', 'Canceled']}
                    value={session}
                    onChange={focus}
                  />
                )}
                {tab === 'Overview' && (
                  <small className="end">
                    As of{' '}
                    {now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </small>
                )}
              </div>
            )}
            {tab === 'Pipeline' && (
              <HiringPipeline
                rows={visible}
                {...{ positions, open, today, save, sessions }}
                position={selected}
                pool={pool}
                configure={(stage) => {
                  const initial =
                    selected ?? available.find((p) => p.position.screening) ?? available[0] ?? positions[0]
                  if (initial) configure({ stage, initial, choices: selected ? [selected] : positions })
                  else edit(newPosition())
                }}
                source={selected && available.includes(selected) ? () => sourceFor(selected) : undefined}
              />
            )}
            {tab === 'Overview' && (
              <Overview
                {...{ rows, sessions, open, positions, today }}
                jobs={pool ? [] : selected ? [selected] : positions}
                view={(destination, filterBy) => {
                  view(destination)
                  if (destination === 'Candidates') filter(filterBy)
                  if (destination === 'Interviews') focus(filterBy)
                }}
              />
            )}
            {tab === 'Open positions' && (
              <PositionTable
                rules={(p) => configure({ stage: 'CV screening', initial: p, choices: [p] })}
                {...{ positions, candidates, open, add, sourceFor }}
                browse={(id) => {
                  select(id)
                  view('Candidates')
                }}
              />
            )}
            {tab === 'Candidates' && (
              <CandidateTable examples={!!loadSamples} rows={visible} {...{ positions, open, today }} />
            )}
            {tab === 'Interviews' && (
              <InterviewTable
                open={open}
                rows={sessions.filter((s) => session === 'All interviews' || s.status === session)}
              />
            )}
            {tab === 'Insights' && (
              <Insights
                examples={!!loadSamples}
                {...{ rows, sessions, positions, open, today }}
                position={selected}
              />
            )}
          </>
        )}
      </div>
      {settings && (
        <PipelineSettings
          positions={settings.choices}
          stage={settings.stage}
          initial={settings.initial}
          save={save}
          close={() => configure(undefined)}
        />
      )}
      {sourcing && (
        <Sourcing
          position={sourcing}
          candidates={candidates}
          open={open}
          add={add}
          close={() => sourceFor(undefined)}
        />
      )}
      {target?.position ? (
        <PositionDialog
          rules={initialView === 'rules'}
          key={target.id}
          initial={target as Position}
          {...actions}
        />
      ) : target?.candidate ? (
        <CandidateDialog
          creating={!!draft}
          key={target.id}
          initial={target as Candidate}
          ask={ask}
          sample={loadSamples ? sampleCv : undefined}
          {...{
            ...actions,
            section:
              initialView === 'screening' && !draft
                ? 'CV screening'
                : initialView === 'interviews' && id
                  ? 'Interviews'
                  : section,
            positions,
            available,
            today,
            now,
            interview,
          }}
        />
      ) : id ? (
        <Notice role="alert">
          Hiring record unavailable.<Button onClick={close}>Back to Hiring</Button>
        </Notice>
      ) : null}
    </Panel>
  )
}
