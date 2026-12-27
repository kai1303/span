import { useEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { Activity, RotateCcw } from 'lucide-react'
import {
  ActivityFeed,
  Button,
  ConfirmDialog,
  DependencyRow,
  DetailsPane,
  Field,
  Input,
  Panel,
  SaveButton,
  Select,
  Status,
  TooltipLink,
  stageOptions,
  type ActivityEvent,
} from './design-system'
import type { Stage } from './workspace'
import './activity-example.css'

const dependencies = [
  {
    direction: 'upstream',
    title: 'Processor approval',
    owner: 'Maya Chen',
    note: 'Waiting for the payment provider to certify the new checkout flow.',
  },
  {
    direction: 'downstream',
    title: 'Mobile checkout',
    owner: 'Leo Tran',
    note: 'The checkout release can start once the migration is complete.',
  },
] as const
function initialEvents(): ActivityEvent[] {
  return [
    { id: 'start', at: Date.now() - 3600000, body: 'Payment migration moved to In Progress' },
    {
      id: 'review',
      at: Date.now() - 600000,
      author: 'Maya Chen',
      body: 'The pilot is stable. Can we schedule the next rollout?',
    },
  ]
}

export function ActivityExample() {
  const [events, setEvents] = useState(initialEvents)
  const [stage, setStage] = useState<Stage>('In Progress')
  const [note, setNote] = useState('Pilot traffic reached 25%')
  const [pending, wait] = useState(false)
  const timer = useRef<number>(undefined)
  const opener = useRef<HTMLElement | null>(null)
  const [selected, inspect] = useState<(typeof dependencies)[number]>()
  const [confirm, ask] = useState(false)
  const [version, reset] = useState(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  function add(body: string, author?: string) {
    const event = { id: crypto.randomUUID(), at: Date.now(), body, author }
    setEvents((prev) => [...prev, event])
  }
  return (
    <Panel id="activity" aria-label="Activity and dependencies">
      <div className="line lib-head">
        <Activity />
        <h2>Activity and dependencies</h2>
        <Button variant="quiet" className="end" disabled={pending} onClick={() => ask(true)}>
          <RotateCcw />
          Reset activity
        </Button>
      </div>
      <div className="pane gallery-activity">
        <div>
          <div className="line ga-title">
            <h2>Payment migration</h2>
            <Status stage={stage} />
          </div>
          {dependencies.map((dep) => (
            <DependencyRow
              key={dep.title}
              {...dep}
              onOpen={() => {
                opener.current = document.activeElement as HTMLElement
                inspect(dep)
              }}
            />
          ))}
          <AnimatePresence mode="wait">
            {selected && (
              <DetailsPane
                key={selected.direction}
                title={selected.title}
                moveFocus
                onClose={() => {
                  inspect(undefined)
                  opener.current?.focus({ preventScroll: true })
                }}
              >
                <small>{selected.owner}</small>
                <p>{selected.note}</p>
                <TooltipLink href="#tracking" hint="Inspect milestones and resources">
                  View project tracking
                </TooltipLink>
              </DetailsPane>
            )}
          </AnimatePresence>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!note.trim() || pending) return
              wait(true)
              // Simulate a slow local save so the pending state is visible.
              timer.current = window.setTimeout(() => {
                add(stage + ' · ' + note.trim())
                setNote('')
                wait(false)
              }, 700)
            }}
          >
            <Field className="em-field">
              Status note
              <Input
                disabled={pending}
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Write an update"
              />
            </Field>
            <div className="line">
              <Select
                label="Workflow stage"
                disabled={pending}
                options={stageOptions}
                value={stage}
                onChange={setStage}
              />
              <div className="end">
                <SaveButton pending={pending} disabled={!note.trim()} />
              </div>
            </div>
          </form>
        </div>
        <ActivityFeed key={version} events={events} onComment={(body) => add(body, 'You')} />
      </div>
      {confirm && (
        <ConfirmDialog
          title="Reset sample activity?"
          action="Reset activity"
          onCancel={() => ask(false)}
          onConfirm={() => {
            setEvents(initialEvents())
            setStage('In Progress')
            setNote('Pilot traffic reached 25%')
            inspect(undefined)
            reset(version + 1)
            ask(false)
          }}
        >
          This clears the comments and updates in this example.
        </ConfirmDialog>
      )}
    </Panel>
  )
}
