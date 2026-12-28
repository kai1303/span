import { useEffect, useRef, useState } from 'react'
import { Box, CalendarDays, ChartColumn, Command, Layers, Search as Magnifier } from 'lucide-react'
import { KeyboardShortcut, MotionButton, Panel, useControlMotion } from './design-system'
import { draftItem, emptyWorkspace, removeItem, type RecordItem } from './workspace'
import { taskRecords } from './domains/workspace/taskPlan'
import { projectRecords } from './domains/delivery/projectPlan'
import { Editor } from './editor/Editor'
import { exampleTime } from './galleryData'
import { Search } from './shell/Search'
import { createShortcutReader, menuKeys, shortcutBlocked } from './shell/shortcuts'

const destinations = [
  { key: 'projects', label: 'Project review', icon: Box },
  { key: 'calendar', label: 'Calendar', icon: CalendarDays },
  { key: 'metrics', label: 'Metrics', icon: ChartColumn },
  { key: 'overlays', label: 'Overlays', icon: Layers },
]

function go(key: string) {
  const target = key === 'projects' ? 'delivery-components' : key
  location.hash = target
  document.getElementById(target)?.scrollIntoView()
}

export function CommandExamples() {
  const example = useRef<HTMLElement>(null)
  const [shown, show] = useState(false)
  const [draft, edit] = useState<RecordItem>()
  const [items, update] = useState(() => [
    { ...draftItem('project'), title: 'Payment migration' },
    { ...draftItem('issue'), title: 'Review checkout errors', body: 'Follow up on the payment migration.' },
    { ...draftItem('document'), title: 'Platform roadmap' },
  ])
  const task = items.find((item) => item.kind === 'issue')
  const { interactive } = useControlMotion()
  useEffect(() => {
    const read = createShortcutReader()
    function handle(e: KeyboardEvent) {
      const rect = example.current!.getBoundingClientRect()
      const action = read(
        e,
        rect.bottom <= 0 ||
          rect.top >= window.innerHeight ||
          shortcutBlocked(e) ||
          (e.target instanceof Element && !!e.target.closest('#overlays')),
      )
      if (!action || action === 'inbox' || action === 'workspaceSearch' || action === 'quickTask') return
      e.preventDefault()
      if (action === 'search') show(true)
      else if (action === 'projects') go(action)
      else edit(draftItem(action))
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [])
  return (
    <Panel ref={example} id="commands" aria-label="Command menu">
      <div className="line lib-head">
        <Command />
        <h2>Command menu</h2>
      </div>
      <div className="pane command-example">
        <MotionButton
          {...interactive}
          className="line"
          aria-haspopup="dialog"
          aria-keyshortcuts="Meta+K Control+K"
          onClick={() => show(true)}
        >
          <Magnifier /> Type a command or search…{' '}
          <span className="end">
            <KeyboardShortcut keys={menuKeys()} />
          </span>
        </MotionButton>
        <div className="line">
          <MotionButton {...interactive} variant="pill" onClick={() => edit(draftItem('issue'))}>
            New task
          </MotionButton>
          {task && (
            <MotionButton {...interactive} variant="pill" onClick={() => edit(task)}>
              Edit task
            </MotionButton>
          )}
          <small>Changes stay in this preview.</small>
          <small className="end" role="status">
            {items.length} sample records
          </small>
        </div>
      </div>
      {shown && (
        <Search
          items={items}
          destinations={destinations}
          close={() => show(false)}
          create={(kind) => edit(draftItem(kind))}
          open={edit}
          go={go}
        />
      )}
      {draft && (
        <Editor
          initial={draft}
          preview
          now={exampleTime}
          createTask={async (plan) => {
            const batch = taskRecords(plan, items)
            update((rows) => [...batch, ...rows])
          }}
          createProject={async (plan) => {
            const batch = projectRecords(plan, items)
            update((rows) => [...batch, ...rows])
          }}
          items={items}
          close={() => edit(undefined)}
          save={async (item) => update((rows) => [item, ...rows.filter((r) => r.id !== item.id)])}
          remove={async (item) =>
            update((rows) => removeItem({ ...emptyWorkspace, items: rows }, item.id).items)
          }
        />
      )}
    </Panel>
  )
}
