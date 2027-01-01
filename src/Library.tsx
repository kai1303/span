import { RadarExample } from './RadarExample'
import { FeedbackExamples } from './FeedbackExamples'
import { RunExamples } from './RunExamples'
import { useState } from 'react'
import { today, exampleTime, sampleMeetings, tasks, events, metrics } from './galleryData'
import { CalendarDays, ChartColumn } from 'lucide-react'
import {
  Button,
  Switcher,
  Panel,
  NextUpCalendar,
  plannerTabs,
  type PlannerView,
  type Meeting,
  Calendar,
  Metrics,
  TrendChart,
  GroupedBars,
  BubbleChart,
  type CalendarEvent,
} from './design-system'
import { parseDay } from './design-system/dates'
import { GalleryNavigation, SectionIndex } from './GalleryNavigation'
import { ActivityExample } from './ActivityExample'
import { AgentExample } from './design-system/corner/AgentExample'
import { DetailExample } from './design-system/detail/DetailExample'
import { ControlsExample } from './design-system/primitives/ControlsExample'
import { Modal } from './Controls'
import { WorkspaceExamples } from './WorkspaceExamples'
import { CommandExamples } from './CommandExamples'
import { IconExamples } from './IconExamples'
import { OverlayExamples } from './OverlayExamples'
import { PickerExamples, TimePickerExample } from './PickerExamples'
import { FormExamples } from './FormExamples'
import { DeliveryExamples } from './DeliveryExamples'
import { SpatialExamples } from './SpatialExamples'
import { IllosChartExamples } from './IllosChartExamples'
import { HeatmapExample } from './HeatmapExample'
import { HomeExamples } from './HomeExamples'
import { CalendarExamples, MeetingComposerExample } from './CalendarExamples'
import './components.css'
import './styles.css'
import './shell/forms.css'
import './library-page.css'

const quarters = [
  { label: 'Q1', first: 120, second: 90 },
  { label: 'Q2', first: 130, second: 115 },
]

function ComparisonExamples() {
  const [quarter, setQuarter] = useState(1)
  const [marked, mark] = useState(false)
  const [direct, showNames] = useState(false)
  const [hover, preview] = useState(-1)
  const [point, inspect] = useState(-1)
  const { first, second } = quarters[quarter]
  const bubbles =
    quarter === 0
      ? [
          { label: 'Index', x: 6, y: 14, size: 9 },
          { label: 'Cache', x: 7, y: 31, size: 14 },
        ]
      : [
          { label: 'Index', x: 4, y: 20, size: 5 },
          { label: 'Cache', x: 8, y: 40, size: 15 },
        ]
  function heading(id: string, title: string) {
    return (
      <div id={id} className="line lib-head">
        <h2>{title}</h2>
        <Switcher
          fit
          className="end"
          label={title + ' quarter'}
          options={[0, 1]}
          optionLabel={(i) => quarters[i].label}
          value={quarter}
          onChange={setQuarter}
        />
      </div>
    )
  }
  return (
    <>
      {heading('grouped-preview', 'Planned and actual')}
      <small role="status">
        {quarters[quarter].label} · {second} of {first} issues completed
      </small>
      <GroupedBars
        label="Planned and actual"
        series={['Planned', 'Actual']}
        data={quarters}
        onSelect={setQuarter}
      />
      {heading('bubble-preview', 'Impact and effort')}
      <Button
        variant="quiet"
        aria-pressed={marked}
        onClick={() => {
          showNames(false)
          mark(!marked)
        }}
      >
        Show initials
      </Button>
      <Button
        variant="quiet"
        aria-pressed={direct}
        onClick={() => {
          mark(false)
          showNames(!direct)
        }}
      >
        Direct labels
      </Button>
      <BubbleChart
        directLabels={direct}
        markers={
          marked || direct
            ? ['IN', 'CA'].map((text, i) => ({
                text: direct ? 'Cost ' + bubbles[i].size : text,
                lit: (hover < 0 ? point : hover) === i,
                preview: direct ? (on: boolean) => preview(on ? i : -1) : undefined,
                selected: point === i,
                choose: () => inspect(point === i ? -1 : i),
              }))
            : undefined
        }
        label="Impact and effort"
        xLabel="Days"
        yLabel="Benefit"
        sizeLabel="Cost"
        data={bubbles}
      />
      {heading('trend-preview', 'Success rate · 99% goal')}
      <TrendChart
        label="Success rate"
        unit="%"
        goal={99}
        data={
          quarter === 0
            ? [
                { date: '2026-03-10', value: 96 },
                { date: '2026-03-13', value: 96.8 },
                { date: '2026-03-15', value: 97.5 },
                { date: '2026-03-16', value: 97 },
              ]
            : [
                { date: '2026-06-10', value: 97 },
                { date: '2026-06-13', value: 98.6 },
                { date: '2026-06-15', value: 98.1 },
                { date: '2026-06-16', value: 99.2 },
              ]
        }
      />
    </>
  )
}

export function Library() {
  const [day, pick] = useState(today),
    [agenda, show] = useState(true)
  const [mode, setMode] = useState<PlannerView | 'Month'>('Next up')
  const [meetings, setMeetings] = useState(sampleMeetings)
  const [focus, reserve] = useState<Meeting>()
  const [metric, pickMetric] = useState('')
  const [range, select] = useState(7)
  const [event, inspect] = useState<CalendarEvent>()
  return (
    <div className="dm library">
      <GalleryNavigation />
      <main className="lib-main">
        <SectionIndex />
        <Panel id="calendar">
          <div className="line lib-head">
            <CalendarDays />
            <h2>Calendar</h2>
            <Switcher
              fit
              className="end"
              label="Calendar view"
              options={plannerTabs}
              value={mode === 'Conflicts' ? 'Next up' : mode}
              onChange={setMode}
              onReselect={setMode}
            />
          </div>
          {mode === 'Month' ? (
            <>
              <Button variant="quiet" onClick={() => show(!agenda)}>
                {agenda ? 'Hide agenda' : 'Show agenda'}
              </Button>
              <Calendar
                value={day}
                today={today}
                onChange={pick}
                events={[...events, ...meetings, ...(focus ? [focus] : [])]}
                onEvent={inspect}
                showAgenda={agenda}
              />
            </>
          ) : (
            <NextUpCalendar
              now={exampleTime}
              meetings={meetings}
              tasks={tasks}
              focus={focus}
              view={mode}
              onView={setMode}
              onFocus={reserve}
              onMove={(id, time) =>
                setMeetings((rows) => rows.map((m) => (m.id === id ? { ...m, time } : m)))
              }
              onSelect={inspect}
              onReset={() => {
                setMeetings(sampleMeetings)
                reserve(undefined)
                setMode('Next up')
              }}
            />
          )}
        </Panel>
        <CalendarExamples />
        <MeetingComposerExample />
        <SpatialExamples />
        <HeatmapExample />
        <IllosChartExamples />
        <Panel id="metrics">
          <div className="line lib-head">
            <ChartColumn />
            <h2>Metrics</h2>
            <Switcher
              fit
              className="end"
              label="Metrics period"
              options={[7, 30]}
              value={range}
              optionLabel={(n) => n + ' days'}
              onChange={select}
            />
          </div>
          <Metrics
            selected={metric}
            onSelect={(id) => pickMetric(id === metric ? '' : id)}
            items={metrics(range)}
            comparisonLabel={'in prior ' + range + ' days'}
          />
          <ComparisonExamples />
          <RadarExample />
        </Panel>
        <WorkspaceExamples />
        <IconExamples />
        <CommandExamples />
        <OverlayExamples />
        <AgentExample />
        <RunExamples />
        <PickerExamples />
        <TimePickerExample />
        <FeedbackExamples />
        <FormExamples />
        <DeliveryExamples />
        <ActivityExample />
        <HomeExamples />
        <DetailExample />
        <ControlsExample />
      </main>
      {event && (
        <Modal title="Event details" onClose={() => inspect(undefined)}>
          <h1>{event.title}</h1>
          <p>
            {parseDay(event.date).toLocaleDateString('en-US', { dateStyle: 'full' })} ·{' '}
            {event.time || 'All day'}
          </p>
          <p>
            {'durationMinutes' in event && String(event.durationMinutes) + ' min · '}
            {event.detail}
          </p>
        </Modal>
      )}
    </div>
  )
}
