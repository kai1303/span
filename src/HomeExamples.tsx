import { Switcher, Panel } from './design-system/primitives'
import { useState, type ReactNode } from 'react'
import {
  Gauge,
  CalendarClock,
  ChartColumn,
  ChartBar,
  ChartPie,
  Clock3,
  LayoutGrid,
  ListChecks,
  Video,
} from 'lucide-react'
import {
  SankeyChart,
  TrafficFlow,
  type TrafficPins,
  sankeyLayout,
  AgendaRow,
  VerticalBarChart,
  ProjectProgress,
  AttentionList,
  CalendarHeatmap,
  CapacityBar,
  DailyTimeline,
  DonutChart,
  MetricTile,
  StackedBarChart,
  UpcomingMeeting,
  type AttentionItem,
  type Meeting,
} from './design-system/home'
import { moveDay, parseDay } from './design-system/dates'
import { Modal } from './Controls'
import './home-examples.css'

// Freeze the gallery at a sample workday. Production widgets default to the local clock.
const date = '2026-12-18'
const meetings: Meeting[] = [
  {
    id: 'sync',
    title: 'Engineering sync',
    time: '09:30',
    date,
    durationMinutes: 30,
    detail: 'Platform',
    preparation: 'Review overnight alerts and assign a follow-up for each blocker.',
  },
  {
    id: 'one',
    title: '1:1 with Maya',
    time: '11:00',
    date,
    durationMinutes: 45,
    detail: 'Growth goals',
    tone: 'mint',
    preparation: 'Check in on mentoring and agree on the next project Maya can lead.',
  },
  {
    id: 'release',
    title: 'Release review',
    time: '14:00',
    date,
    durationMinutes: 60,
    detail: 'Search migration',
    tone: 'amber',
    preparation: 'Bring rollout metrics and confirm the rollback owner.',
  },
]
const actions: AttentionItem[] = [
  { id: 'launch', title: 'Confirm the launch owner', due: 'Overdue', urgent: true },
  { id: 'review', title: 'Review the migration plan', due: '13:30' },
  { id: 'notes', title: 'Send weekly team update', due: '16:30' },
]
const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((label, i) => ({
  label,
  values: {
    focus: [3, 2, 4, 2.5, 3.5][i],
    meetings: [2, 3.5, 1, 3, 2.25][i],
    reviews: [1.5, 1, 1.5, 2, 1][i],
  },
}))
const series = [
  { key: 'focus', label: 'Focus' },
  { key: 'meetings', label: 'Meetings' },
  { key: 'reviews', label: 'Reviews' },
]
const history = Array.from({ length: 140 }, (_, i) => {
  const day = moveDay(date, i - 139)
  const weekday = parseDay(day).getDay()
  return {
    date: day,
    value:
      weekday === 0 || weekday === 6
        ? 0
        : [1, 4, 2, 6, 3, 2, 5, 1, 3, 0, 4, 7, 2, 3, 5, 3, 1, 2, 5][(i * 3 + Math.floor(i / 7)) % 19],
  }
})
const hours = [
  2, 3, 1, 3.5, 4, 2, 3, 1.5, 2.5, 3.5, 2.5, 1.5, 2.25, 2, 3, 1.5, 2.75, 3, 3.5, 2.5, 1.75, 2.5, 3, 2, 3.5, 3,
  2, 4, 2.5, 3.5,
]
const focusHours = hours.map((value, i) => ({
  label: parseDay(moveDay(date, i + 1 - hours.length)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  }),
  value,
}))

const paths: import('./design-system/home/sankey').RibbonPath[] = [
  ['Request', 'Core', 'Released'],
  ['Bug', 'Core', 'In review'],
  ['Request', 'Core', 'In review'],
  ['Bug', 'Web', 'Released'],
  ['Bug', 'Web', 'Planned'],
  ['Request', 'Mobile', 'Planned'],
].map(([a, b, c], i) => ({
  id: String(i),
  steps: [
    { id: a, label: a },
    { id: b, label: b },
    { id: c, label: c },
  ],
}))
const flow = sankeyLayout(paths)
const extendedFlow = sankeyLayout(
  paths.map(({ id, steps }, i) => ({
    id,
    steps: [{ id: 'owner' + (i % 2), label: i % 2 ? 'Maya' : 'Leo' }, ...steps],
  })),
)
const lastWeek = focusHours.slice(-7)

function Example({
  id,
  icon,
  title,
  caption,
  children,
  wide = false,
}: {
  id?: string
  icon: ReactNode
  title: string
  caption?: ReactNode
  children: ReactNode
  wide?: boolean
}) {
  return (
    <Panel id={id} className={'hm-example pane' + (wide ? ' hm-wide' : '')}>
      <div className="line hm-title">
        {icon}
        <h2>{title}</h2>
        {typeof caption === 'string' ? <small className="end">{caption}</small> : caption}
      </div>
      {children}
    </Panel>
  )
}
export function HomeExamples() {
  const [trafficPins, pinRoute] = useState<TrafficPins>({})
  const [stages, setStages] = useState(3)
  const [branch, chooseBranch] = useState('')
  const [workload, setWorkload] = useState('Hours')
  const [focusDays, setFocusDays] = useState(30)
  const [time, setTime] = useState('10:15')
  const [event, inspect] = useState<Meeting>()
  const [items, setItems] = useState(actions)
  const [plan, setPlan] = useState('Balanced')
  const [snapshot, setSnapshot] = useState('Current')
  const busy = plan === 'Busy'
  const current = snapshot === 'Current'
  const focus = busy ? 2 : 3.5
  const now = new Date(date + 'T' + time)
  return (
    <Panel id="home-components">
      <div className="line lib-head">
        <LayoutGrid />
        <h2>Home components</h2>
        <div className="line end">
          <small>Sample time</small>
          <Switcher
            fit
            label="Sample time"
            options={['10:15', '11:20', '16:00']}
            value={time}
            onChange={setTime}
          />
        </div>
      </div>
      <div className="line lib-head">
        <small>Sample day plan</small>
        <Switcher
          fit
          label="Sample day plan"
          options={['Balanced', 'Busy']}
          value={plan}
          onChange={setPlan}
        />
      </div>
      <div className="hm-samples">
        <MetricTile
          metric={{
            id: 'focus',
            label: 'Planned focus time',
            value: focus,
            previous: 2.5,
            unit: 'h',
          }}
          comparisonLabel="yesterday"
        />
        <Example title="Daily capacity" icon={<Gauge />}>
          <CapacityBar plannedMinutes={busy ? 525 : 405} availableMinutes={480} />
        </Example>
        <Example title="Up next" icon={<Video />}>
          <UpcomingMeeting meetings={meetings} now={now} />
        </Example>
        <Example id="timeline-preview" title="Daily timeline" icon={<Clock3 />} caption="Fri, Dec 18" wide>
          <DailyTimeline date={date} meetings={meetings} now={now} onSelect={inspect} />
        </Example>
        <Example id="allocation-preview" title="Time allocation" icon={<ChartPie />} caption="Today">
          <DonutChart
            label="Time allocation"
            data={[
              { label: 'Focus', value: focus },
              { label: 'Meetings', value: busy ? 5.75 : 2.25 },
              { label: 'Reviews', value: 1 },
              { label: 'Available', value: busy ? 0 : 1.25, color: '#55596b' },
            ]}
            unit="h"
          />
        </Example>
        <Example
          id="flow-preview"
          title="Sankey diagram"
          icon={<ChartBar />}
          wide
          caption={
            <Switcher
              fit
              label="Stage count"
              options={[3, 4]}
              optionLabel={(n) => n + ' stages'}
              value={stages}
              onChange={(n) => {
                setStages(n)
                chooseBranch('')
              }}
            />
          }
        >
          <SankeyChart
            label="Work by type, team and status"
            key={stages}
            headings={stages === 4 ? ['Engineer', 'Type', 'Team', 'Status'] : ['Type', 'Team', 'Status']}
            layout={stages === 4 ? extendedFlow : flow}
            selected={branch}
            onSelect={chooseBranch}
          />
        </Example>
        <Example id="traffic-preview" title="Traffic flow" icon={<ChartColumn />} wide>
          <TrafficFlow
            label="Request flow"
            routes={[
              { steps: ['Web', 'Search', 'Cache', 'Success'], weight: 75 },
              { steps: ['App', 'Search', 'Index', 'Success'], weight: 22 },
              { steps: ['Web', 'Files', 'Store', 'Error'], weight: 3 },
            ]}
            headings={['Client', 'Service', 'Source', 'Result']}
            order={[[], [], [], []]}
            format={(n) => n + ' requests'}
            pins={trafficPins}
            onChange={pinRoute}
          />
        </Example>
        <Example
          id="workload-preview"
          title="Weekly workload"
          icon={<ChartColumn />}
          caption={
            <Switcher
              fit
              label="Workload units"
              options={['Hours', 'Share']}
              value={workload}
              onChange={setWorkload}
            />
          }
        >
          <small>
            {workload === 'Hours'
              ? 'Dashed line · 6h average last week'
              : 'Share of daily hours · Dec 14 – 18'}
          </small>
          <StackedBarChart
            summary={
              workload === 'Share'
                ? { label: 'Week', values: { focus: 15, meetings: 11.75, reviews: 7 } }
                : undefined
            }
            percent={workload === 'Share'}
            baseline={workload === 'Hours' ? 6 : undefined}
            label="Weekly workload"
            series={series}
            data={week}
            unit="h"
          />
        </Example>
        <Example
          id="focus-preview"
          title="Focus time"
          icon={<ChartColumn />}
          caption={
            <Switcher
              fit
              className="end hm-period"
              label="Focus time range"
              options={[7, 30]}
              value={focusDays}
              optionLabel={(n) => n + ' days'}
              onChange={setFocusDays}
            />
          }
        >
          <VerticalBarChart label="Focus time" data={focusDays === 7 ? lastWeek : focusHours} unit="h" />
        </Example>
        <Example id="reviews-preview" title="Reviews completed" icon={<LayoutGrid />} caption="20 weeks">
          <CalendarHeatmap label="Review activity" data={history} endDate={date} unit=" reviews" />
        </Example>
        <Example
          id="progress-preview"
          title="Project progress"
          icon={<ChartBar />}
          caption={
            <Switcher
              fit
              className="end"
              label="Progress snapshot"
              options={['Previous', 'Current']}
              value={snapshot}
              onChange={setSnapshot}
            />
          }
          wide
        >
          <ProjectProgress
            projects={[
              { id: 'search', label: 'Search migration', completed: current ? 34 : 28, total: 40 },
              { id: 'platform', label: 'Platform reliability', completed: current ? 15 : 11, total: 24 },
              { id: 'onboarding', label: 'Developer onboarding', completed: current ? 5 : 3, total: 16 },
            ]}
          />
        </Example>
        <Example id="agenda-preview" title="Agenda" icon={<CalendarClock />} caption="Today">
          {meetings.map((meeting) => (
            <AgendaRow key={meeting.id} meeting={meeting} onSelect={inspect} />
          ))}
        </Example>
        <Example
          id="attention-preview"
          title="Needs attention"
          icon={<ListChecks />}
          caption={items.filter((i) => !i.done).length + ' open'}
        >
          <AttentionList
            items={items}
            onChange={(id, done) =>
              setItems((previous) => previous.map((i) => (i.id === id ? { ...i, done } : i)))
            }
          />
        </Example>
      </div>
      {event && (
        <Modal title="Meeting details" onClose={() => inspect(undefined)}>
          <h1>{event.title}</h1>
          <p>
            {event.time} · {event.durationMinutes} min · {event.detail}
          </p>
          <p>{event.preparation}</p>
        </Modal>
      )}
    </Panel>
  )
}
