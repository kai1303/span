import { useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  Copy,
  Ellipsis,
  Layers,
  Pin,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  SquarePen,
  Star,
} from 'lucide-react'
import {
  Button,
  ProjectComposer,
  ProjectIcon,
  Panel,
  Popover,
  Tooltip,
  ContextMenu,
  LayoutIcon,
  Select,
  Switcher,
  useControlMotion,
  type ContextTarget,
  type MenuOption,
} from './design-system'
import { layouts, Records } from './Controls'
import { stageOptions } from './design-system/WorkflowStatus'
import { draftItem, stages, type Stage } from './workspace'
import { dateKey, moveDay } from './design-system/dates'
import type { RecordItem } from './workspace'
type ExampleProject = RecordItem & { milestones?: RecordItem[]; dependencies?: string[] }
const samplePeople = ['Jordan', 'Maya Chen', 'Leo Tran'].map((title) => ({
  ...draftItem('person'),
  id: title,
  title,
}))
const sampleObjective = { ...draftItem('objective'), title: 'Reduce checkout failures' }
import './overlay-examples.css'

const properties = ['ID', 'Milestones', 'Summary', 'Status', 'Members', 'Start date', 'Target date']
const today = dateKey(new Date())
function examples(): ExampleProject[] {
  return ['Payment migration', 'Search performance', 'Platform reliability'].map((title, i) => ({
    ...draftItem('project'),
    title,
    summary: ['Checkout', 'Discovery', 'Infrastructure'][i],
    status: stages[i + 1],
    people: [['Jordan', 'Maya Chen'], ['Leo Tran'], ['Maya Chen']][i],
    start: moveDay(today, -i * 10),
    target: moveDay(today, 14 - i * 9),
    milestones: [{ ...draftItem('issue'), title: 'First release', labels: ['Milestone'] }],
  }))
}
function DisplayRow({
  label,
  value,
  change,
  values,
}: {
  label: string
  value: string
  change: (value: string) => void
  values: string[]
}) {
  return (
    <div className="ds-panel-row">
      {label}
      <Select
        label={label}
        value={value}
        options={values.map((name) => ({ value: name, label: name }))}
        onChange={change}
      />
    </div>
  )
}
type Action = Stage | 'edit' | 'copy' | 'pin' | 'status'
function Preview() {
  const [rows, setRows] = useState(examples)
  const [draft, edit] = useState<ExampleProject>()
  const [menu, openMenu] = useState<ContextTarget & { row: ExampleProject }>()
  const [layout, show] = useState<(typeof layouts)[number]>('List')
  const [group, groupBy] = useState('No grouping')
  const [order, orderBy] = useState('Manual')
  const [closed, setClosed] = useState('All')
  const [fields, setFields] = useState(['Status', 'Target date'])
  const prefix = useRef(0)
  const { reveal } = useControlMotion()
  const create = () => edit(draftItem('project'))
  const update = (item: ExampleProject) =>
    setRows((prev) =>
      prev.some((r) => r.id === item.id) ? prev.map((r) => (r.id === item.id ? item : r)) : [item, ...prev],
    )
  const visible = rows
    .filter((row) => closed === 'All' || !['Completed', 'Canceled'].includes(row.status))
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        (order === 'Name'
          ? a.title.localeCompare(b.title)
          : order === 'Target date'
            ? a.target.localeCompare(b.target)
            : 0),
    )
  const actions: MenuOption<Action>[] = menu
    ? [
        {
          label: 'Status',
          value: 'status',
          icon: (
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden>
              <path d="M13.5 8C13.5 4.96243 11.0376 2.5 8 2.5C4.96243 2.5 2.5 4.96243 2.5 8C2.5 11.0376 4.96243 13.5 8 13.5C11.0376 13.5 13.5 11.0376 13.5 8ZM15 8C15 11.866 11.866 15 8 15C4.13401 15 1 11.866 1 8C1 4.13401 4.13401 1 8 1C11.866 1 15 4.13401 15 8ZM12 8C12 10.2091 10.2091 12 8 12V4C10.2091 4 12 5.79086 12 8Z" />
            </svg>
          ),
          shortcut: 'S',
          submenu: { label: 'Status', options: stageOptions, value: menu.row.status },
        },
        { label: 'Edit project…', value: 'edit', icon: <SquarePen />, shortcut: 'E' },
        { label: 'Make a copy…', value: 'copy', icon: <Copy />, divider: true },
        { label: menu.row.pinned ? 'Unfavorite' : 'Favorite', value: 'pin', icon: <Star />, shortcut: 'F' },
      ]
    : []
  function openActions(row: ExampleProject, trigger: HTMLElement) {
    const box = trigger.getBoundingClientRect()
    openMenu({ row, trigger, x: box.left, y: box.bottom + 4 })
  }
  function project(row: ExampleProject) {
    const values: Record<string, string | undefined> = {
      ID: 'PRJ-' + row.id.slice(-4).toUpperCase(),
      Milestones:
        row.milestones?.length === 1 ? '1 milestone' : (row.milestones?.length ?? 0) + ' milestones',
      Summary: row.summary,
      Members: row.people?.join(', '),
      'Start date': row.start,
      'Target date': row.target,
    }
    return (
      <div
        key={row.id}
        className="line ov-row"
        onContextMenu={(e) => {
          e.preventDefault()
          openMenu({ row, trigger: e.currentTarget.querySelector('button')!, x: e.clientX, y: e.clientY })
        }}
        onKeyDown={(e) => {
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault()
            openActions(row, e.target as HTMLElement)
          }
        }}
      >
        <Button className="line ov-name" onClick={() => edit(row)} aria-keyshortcuts="Shift+F10">
          <ProjectIcon item={row} />
          <span className="clip">{row.title}</span>
          {row.pinned && <Pin />}
        </Button>
        <div className="line ov-meta">
          {properties
            .filter((name) => fields.includes(name))
            .map((name) =>
              name === 'Status' ? (
                <span className="line" key={name}>
                  {stageOptions.find((s) => s.value === row.status)?.icon}
                  {row.status}
                </span>
              ) : (
                values[name] && <span key={name}>{values[name]}</span>
              ),
            )}
        </div>
        <Button
          variant="quiet"
          aria-label={'Actions for ' + row.title}
          aria-haspopup="menu"
          aria-expanded={menu?.row === row}
          onClick={(e) => openActions(row, e.currentTarget)}
        >
          <Ellipsis />
        </Button>
      </div>
    )
  }
  return (
    <motion.div
      {...reveal}
      className="pane ov-demo"
      onKeyDown={(e) => {
        if (
          e.metaKey ||
          e.ctrlKey ||
          e.altKey ||
          e.repeat ||
          draft ||
          menu ||
          (e.target as HTMLElement).closest('[popover]')
        )
          return
        if (e.key.toLowerCase() === 'p' && Date.now() - prefix.current < 1200) {
          e.preventDefault()
          create()
        }
        prefix.current = e.key.toLowerCase() === 'n' ? Date.now() : 0
      }}
    >
      <div className="line ov-tools">
        <h2>Projects</h2>
        <Popover
          label="Display options"
          className="pill end"
          trigger={
            <>
              <SlidersHorizontal /> Display
            </>
          }
          align="end"
        >
          {() => (
            <>
              <Switcher
                label="Project layout"
                options={layouts}
                value={layout}
                onChange={show}
                icon={(name) => <LayoutIcon name={name} />}
              />
              <div className="ds-panel-group">
                {layout === 'List' && (
                  <DisplayRow
                    label="Grouping"
                    value={group}
                    change={groupBy}
                    values={['No grouping', 'Status']}
                  />
                )}
                <DisplayRow
                  label="Ordering"
                  value={order}
                  change={orderBy}
                  values={['Manual', 'Name', 'Target date']}
                />
              </div>
              <div className="ds-panel-group">
                <DisplayRow
                  label="Show closed projects"
                  value={closed}
                  change={setClosed}
                  values={['All', 'None']}
                />
              </div>
              {layout === 'List' && (
                <div className="ds-panel-group ov-display">
                  <div>List options</div>
                  <small>Display properties</small>
                  <div>
                    {properties.map((name) => (
                      <Button
                        key={name}
                        aria-pressed={fields.includes(name)}
                        onClick={() =>
                          setFields((prev) =>
                            prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name],
                          )
                        }
                      >
                        {name}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </Popover>
        <Tooltip variant="pill" hint="Create new project" shortcut={['N', 'then', 'P']} onClick={create}>
          <Plus /> New project
        </Tooltip>
      </div>
      {!visible.length ? (
        <small className="ov-no-results">No open projects</small>
      ) : layout !== 'List' ? (
        <div className="ov-scroll">
          <Records items={visible} layout={layout} onOpen={edit} change={update} />
        </div>
      ) : group === 'Status' ? (
        stages.map((stage) => {
          const matches = visible.filter((row) => row.status === stage)
          return (
            matches.length > 0 && (
              <div key={stage}>
                <small className="ov-group">{stage}</small>
                {matches.map(project)}
              </div>
            )
          )
        })
      ) : (
        visible.map(project)
      )}
      {menu && (
        <ContextMenu
          target={menu}
          label={'Actions for ' + menu.row.title}
          options={actions}
          onClose={() => openMenu(undefined)}
          onSelect={(action) => {
            const row = menu.row
            if (action === 'edit') edit(row)
            else if (action === 'copy')
              edit({ ...row, id: crypto.randomUUID(), title: row.title + ' (copy)' })
            else if (action === 'pin') update({ ...row, pinned: !row.pinned })
            else if (action !== 'status') update({ ...row, status: action })
          }}
        />
      )}
      {draft && (
        <ProjectComposer
          initial={draft}
          editing={rows.some((row) => row.id === draft.id)}
          removal={
            rows.some((row) => row.id === draft.id)
              ? {
                  name: 'project',
                  title: draft.title,
                  remove: async () =>
                    setRows((prev) =>
                      prev
                        .filter((row) => row.id !== draft.id)
                        .map((row) => ({
                          ...row,
                          dependencies: row.dependencies?.filter((id) => id !== draft.id),
                        })),
                    ),
                }
              : undefined
          }
          items={[...rows, ...samplePeople, sampleObjective]}
          mentions={[...rows, ...samplePeople]
            .filter((r) => r.id !== draft.id)
            .map((r) => ({ label: r.title, kind: r.kind, href: '#overlays' }))}
          close={() => edit(undefined)}
          milestones={draft.milestones}
          dependencies={draft.dependencies}
          save={async ({ project, milestones, dependencies }) =>
            update({ ...project, milestones, dependencies })
          }
        />
      )}
    </motion.div>
  )
}
export function OverlayExamples() {
  const [version, reset] = useState(0)
  return (
    <Panel id="overlays" aria-label="Overlays">
      <div className="line lib-head">
        <Layers />
        <h2>Overlays</h2>
        <Button variant="quiet" className="end" onClick={() => reset(version + 1)}>
          <RotateCcw />
          Reset examples
        </Button>
      </div>
      <Preview key={version} />
      <small>
        Hover or focus New project for its tooltip, then click to open the modal. Display opens a popover.
        Right-click a list row or press Shift + F10 for its context menu.
      </small>
    </Panel>
  )
}
