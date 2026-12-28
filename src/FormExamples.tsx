import { useId, useState } from 'react'
import { motion } from 'motion/react'
import { ListFilter, RotateCcw } from 'lucide-react'
import {
  Button,
  Checkbox,
  Collapse,
  Field,
  Input,
  LayoutIcon,
  Panel,
  Radio,
  Switcher,
  Toggle,
  useControlMotion,
  SearchField,
} from './design-system'
import { layouts, Modal, Records } from './Controls'
import { draftItem, type RecordItem, type Stage } from './workspace'
import { moveDay, dateKey } from './design-system/dates'
import './form-examples.css'

const today = dateKey(new Date())
function project(id: string, title: string, status: Stage, start: number, target: number): RecordItem {
  return {
    ...draftItem('project'),
    id,
    title,
    status,
    start: moveDay(today, start),
    target: moveDay(today, target),
  }
}
const examples = [
  project('payment', 'Payment migration', 'In Progress', -9, 6),
  project('search', 'Search performance', 'Planned', 3, 45),
  project('platform', 'Platform reliability', 'In Progress', -4, 3),
  project('billing', 'Billing dashboard', 'Completed', -14, -3),
]
const periods = ['All dates', '30 days', '90 days'] as const
const stages = ['Planned', 'In Progress'] as const
const columns: Stage[] = [...stages, 'Completed']

function Preview() {
  const [query, search] = useState('')
  const [period, setPeriod] = useState<(typeof periods)[number]>('All dates')
  const [sort, order] = useState('Target date')
  const [included, filter] = useState<readonly string[]>(stages)
  const [completed, show] = useState(false)
  const [layout, switchTo] = useState<(typeof layouts)[number]>('List')
  const [selected, inspect] = useState<RecordItem>()
  const [items, update] = useState(examples)
  const { reveal, reduced } = useControlMotion()
  const id = useId()
  const until = period === 'All dates' ? undefined : moveDay(today, parseInt(period, 10) - 1)
  const rows = items
    .filter(
      (item) =>
        (!until || (item.target >= today && item.target <= until)) &&
        item.title.toLowerCase().includes(query.trim().toLowerCase()) &&
        (item.status === 'Completed' ? completed : included.includes(item.status)),
    )
    .sort((a, b) =>
      sort === 'Target date' ? a.target.localeCompare(b.target) : a.title.localeCompare(b.title),
    )
  return (
    <>
      <motion.div
        className="pane fe-controls"
        initial={reduced ? false : { opacity: 0, y: 4 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={reveal.transition}
      >
        <Field className="fe-row">
          <span>
            Input<small>Filter projects</small>
          </span>
          <SearchField
            label="Filter projects"
            placeholder="Search projects…"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </Field>
        <div className="fe-row">
          <span>
            Radio<small>Order by</small>
          </span>
          <div className="fe-options" role="radiogroup" aria-label="Order by">
            {['Target date', 'Name'].map((s) => (
              <Field className="line" key={s}>
                <Radio name={id + 'order'} value={s} checked={sort === s} onChange={() => order(s)} />
                {s}
              </Field>
            ))}
          </div>
        </div>
        <div className="fe-row">
          <span>
            Checkbox<small>Active statuses</small>
          </span>
          <div className="fe-options" role="group" aria-label="Active statuses">
            <Field className="line">
              <Checkbox
                checked={included.length === stages.length}
                indeterminate={included.length > 0 && included.length < stages.length}
                onChange={(e) => filter(e.target.checked ? stages : [])}
              />
              All
            </Field>
            {stages.map((stage) => (
              <Field className="line" key={stage}>
                <Checkbox
                  checked={included.includes(stage)}
                  onChange={(e) =>
                    filter(e.target.checked ? [...included, stage] : included.filter((s) => s !== stage))
                  }
                />
                {stage}
              </Field>
            ))}
          </div>
        </div>
        <Field className="fe-row">
          <span>
            Toggle<small>Show completed projects</small>
          </span>
          <Toggle
            aria-label="Show completed projects"
            checked={completed}
            onChange={(e) => show(e.target.checked)}
          />
        </Field>
        <div className="fe-row">
          <span>
            Text switcher<small>Project target dates</small>
          </span>
          <Switcher
            className="fe-period"
            label="Project target dates"
            options={periods}
            value={period}
            onChange={setPeriod}
            panelId={id}
          />
        </div>
        <div className="fe-row">
          <span>
            Icon switcher<small>Project layout</small>
          </span>
          <Switcher
            compact
            label="Project layout"
            value={layout}
            options={layouts}
            onChange={switchTo}
            panelId={id}
            icon={(name) => <LayoutIcon name={name} />}
          />
        </div>
        <div className="fe-row">
          <span>
            Vertical icon cards<small>Project layout</small>
          </span>
          <Switcher
            cards
            compact
            label="Project layout cards"
            options={layouts}
            value={layout}
            onChange={switchTo}
            panelId={id}
            icon={(name) => <LayoutIcon name={name} />}
          />
        </div>
      </motion.div>
      <div className="line fe-heading">
        <h2>Preview</h2>
        <small role="status">
          {rows.length} {rows.length === 1 ? 'project' : 'projects'}
        </small>
      </div>
      <div id={id} className="pane fe-preview" role="tabpanel" aria-label={layout} tabIndex={0}>
        <motion.div {...reveal} key={layout + sort + period}>
          {rows.length ? (
            <Records
              columns={columns}
              items={rows}
              layout={layout}
              onOpen={inspect}
              change={(next) => update((old) => old.map((r) => (r.id === next.id ? next : r)))}
            />
          ) : (
            <p>No matching projects</p>
          )}
        </motion.div>
      </div>
      {selected && (
        <Modal title="Project preview" onClose={() => inspect(undefined)}>
          <h1>{selected.title}</h1>
          <p>
            {selected.status} · {selected.start} – {selected.target}
          </p>
        </Modal>
      )}
    </>
  )
}
export function FormExamples() {
  const [expanded, expand] = useState(false)
  const more = useId()
  const [version, reset] = useState(0)
  const [name, rename] = useState('')
  return (
    <Panel id="form-components" aria-labelledby="fe-title">
      <div className="line lib-head">
        <ListFilter />
        <h2 id="fe-title">Inputs and selection</h2>
        <small>Sample data</small>
        <Button
          className="end"
          variant="quiet"
          onClick={() => {
            reset((v) => v + 1)
            rename('')
            expand(false)
          }}
        >
          <RotateCcw />
          Reset preview
        </Button>
      </div>
      <Preview key={version} />
      <div className="fe-more">
        <Button
          variant="quiet"
          aria-expanded={expanded}
          aria-controls={expanded ? more : undefined}
          onClick={() => expand(!expanded)}
        >
          {expanded ? 'Hide extra states' : 'More states'}
        </Button>
        <Collapse id={more} open={expanded}>
          <div className="pane fe-controls">
            <div className="fe-row">
              <span>Small</span>
              <div className="fe-options">
                <Field className="line">
                  <Radio name="compact-example" controlSize="small" defaultChecked />
                  Weekly
                </Field>
                <Field className="line">
                  <Radio name="compact-example" controlSize="small" />
                  Monthly
                </Field>
                <Field className="line">
                  <Checkbox controlSize="small" defaultChecked />
                  Remind me
                </Field>
              </div>
            </div>
            <div className="fe-row">
              <span>Disabled</span>
              <div className="fe-options">
                <Field className="line">
                  <Radio disabled />
                  Manual
                </Field>
                <Field className="line">
                  <Checkbox disabled defaultChecked />
                  Locked
                </Field>
                <Field className="line">
                  <Toggle disabled defaultChecked />
                  Pinned
                </Field>
              </div>
            </div>
            <div className="fe-row">
              <span>Disabled switcher</span>
              <Switcher
                label="Disabled layout"
                disabled
                value="Board"
                options={layouts}
                icon={(name) => <LayoutIcon name={name} />}
                onChange={() => {}}
              />
            </div>
            <Field className="fe-row">
              <span>Disabled input</span>
              <Input disabled value="Payment migration" />
            </Field>
            <Field className="fe-row">
              <span>
                Validation<small>Enter a project name</small>
              </span>
              <Input
                placeholder="Required"
                required
                aria-invalid={!name.trim()}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </Field>
          </div>
        </Collapse>
      </div>
    </Panel>
  )
}
