import { RadialMap } from './design-system/RadialMap'
import { ReorderList } from './design-system/ReorderList'
import { KanbanBoard } from './design-system/KanbanBoard'
import { ProcessSankey } from './design-system/home/ProcessSankey'
import { processLayout } from './design-system/home/processFlow'
import { DraftDialog } from './design-system/DraftDialog'
import { useState } from 'react'
import { Box, ClipboardList, Layers, PenLine, RotateCcw, Network } from 'lucide-react'
import {
  Button,
  ConnectionMap,
  Panel,
  Modal,
  Input,
  DatePicker,
  ViewTabs,
  useView,
  RichTextEditor,
  MilestoneTracker,
  HealthUpdateCard,
  Switcher,
  ProjectProgressGraph,
  ProjectHoverCard,
  ResourceList,
  HealthIndicator,
  type Milestone,
  type Dimension,
} from './design-system'
import { writingTemplates } from './editor/templates'
import { colors } from './domains/delivery/colors'
import './workspace-examples.css'

const projects = [
  { title: 'Payment migration', lead: 'Maya Chen', health: 'At risk', target: 'Jan 08', done: 12, scope: 18 },
  {
    title: 'Platform reliability',
    lead: 'Leo Tran',
    health: 'On track',
    target: 'Jan 14',
    done: 11,
    scope: 14,
  },
  { title: 'Search performance', lead: 'Maya Chen', health: 'On track', target: 'Jan 22', done: 6, scope: 9 },
  { title: 'API consolidation', lead: 'Leo Tran', health: 'Off track', target: 'Jan 26', done: 2, scope: 12 },
  { title: 'Mobile checkout', lead: 'Eva Park', health: 'At risk', target: 'Jan 29', done: 3, scope: 8 },
] as const
type Example = (typeof projects)[number]
const dimensions: Dimension<Example>[] = [
  { label: 'Health', read: (r) => r.health },
  { label: 'Lead', read: (r) => r.lead },
  { label: 'Target', read: (r) => r.target },
  { label: 'Project', read: (r) => r.title },
]
function ExampleViews() {
  const [tab, setTab] = useState<'all' | 'watch'>('all')
  const [project, inspect] = useState<Example>()
  const watch = projects.filter((p) => p.health !== 'On track')
  const view = useView(tab === 'all' ? [...projects] : watch, dimensions, {
    initialGroup: 'Health',
    expanded: true,
    choices: [...projects],
  })
  return (
    <>
      <ViewTabs
        label="Project views"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'all', label: 'All projects', count: view.match([...projects]).length },
          { key: 'watch', label: 'Needs attention', count: view.match(watch).length },
        ]}
      />
      {view.tools}
      {view.wrap(
        view.rows.length ? (
          view.grouped((rows) => (
            <>
              {rows.map((p) => (
                <Button className="line wx-project" key={p.title} onClick={() => inspect(p)}>
                  <Box />
                  <ProjectHoverCard
                    {...p}
                    color={colors[p.health]}
                    date={p.target}
                    complete={p.done}
                    total={p.scope}
                  >
                    <span className="clip">{p.title}</span>
                  </ProjectHoverCard>
                  <small className="end">{p.lead}</small>
                  <HealthIndicator label={p.health} color={colors[p.health]} />
                  <small>{p.target}</small>
                </Button>
              ))}
            </>
          ))
        ) : (
          <div className="wx-none">
            No matching projects{' '}
            <Button variant="pill" onClick={view.reset}>
              Clear filters
            </Button>
          </div>
        ),
      )}
      {project && (
        <Modal title={project.title} onClose={() => inspect(undefined)}>
          <HealthUpdateCard
            date={project.target}
            health={project.health}
            color={colors[project.health]}
            text={project.lead + ' · ' + project.done + ' of ' + project.scope + ' tasks completed'}
          />
        </Modal>
      )}
    </>
  )
}
const points = [12, 14, 14, 16, 16, 18, 18].map((scope, i) => ({
  date: '2026-12-' + (10 + i * 3),
  scope,
  done: [1, 3, 5, 6, 8, 11, 12][i],
}))
const initial: Milestone[] = [
  { id: '1', title: 'Sandbox validation', target: '2026-12-12', done: true },
  { id: '2', title: 'Pilot rollout', target: '2026-12-30', done: false },
  { id: '3', title: 'General availability', target: '2027-01-08', done: false },
]
const docs = [
  {
    id: 'd',
    kind: 'document' as const,
    title: 'Rollout plan',
    body: 'Start with the pilot cohort. Review payment failures before expanding.',
  },
  { id: 'l', kind: 'link' as const, title: 'Integration guide', body: 'https://example.com/guide' },
]
const updates = {
  'On track': 'Finance approved the rollout. The next pilot starts on Monday.',
  'At risk': 'Pilot traffic is stable. Finance sign-off is still pending.',
  'Off track': 'The pilot is paused until the provider resolves a settlement error.',
}
function TrackingExample() {
  const [health, changeHealth] = useState<keyof typeof updates>('At risk')
  const [items, set] = useState(initial)
  const [resources, save] = useState(docs)
  const [draft, edit] = useState<{
    id: string
    title: string
    kind: 'milestone' | 'document' | 'link'
    body: string
  }>()
  const close = () => edit(undefined)
  function apply() {
    if (!draft) return
    if (draft.kind === 'milestone')
      set((old) => [
        ...old.filter((r) => r.id !== draft.id),
        {
          id: draft.id,
          title: draft.title,
          target: draft.body,
          done: old.find((r) => r.id === draft.id)?.done ?? false,
        },
      ])
    else
      save((old) => [
        ...old.filter((r) => r.id !== draft.id),
        { ...draft, kind: draft.kind as 'document' | 'link' },
      ])
  }
  const original =
    draft?.kind === 'milestone'
      ? items.find((r) => r.id === draft.id)
      : resources.find((r) => r.id === draft?.id)
  const dirty =
    draft &&
    (draft.title !== (original?.title ?? '') ||
      draft.body !== (original ? ('target' in original ? original.target : original.body) : ''))
  return (
    <div className="wx-grid">
      <div>
        <ProjectProgressGraph points={points} />
        <Switcher
          label="Project health"
          fit
          options={['On track', 'At risk', 'Off track']}
          value={health}
          onChange={changeHealth}
        />
        <HealthUpdateCard date="Dec 28" health={health} color={colors[health]} text={updates[health]} />
      </div>
      <div>
        <MilestoneTracker
          items={items}
          toggle={(id) => set((old) => old.map((m) => (m.id === id ? { ...m, done: !m.done } : m)))}
          add={() => edit({ id: crypto.randomUUID(), kind: 'milestone', title: '', body: '' })}
          open={(id) => {
            const m = items.find((m) => m.id === id)!
            edit({ ...m, kind: 'milestone', body: m.target })
          }}
        />
        <ResourceList
          items={resources}
          open={(id) => edit(resources.find((r) => r.id === id))}
          add={(kind) => edit({ id: crypto.randomUUID(), title: '', kind, body: '' })}
        />
      </div>
      {draft && (
        <DraftDialog
          title={'Sample ' + draft.kind}
          close={close}
          onSave={apply}
          dirty={!!dirty}
          disabled={!draft.title.trim() || !dirty}
          action="Save sample"
        >
          <div className="wx-edit">
            <Input
              aria-label="Title"
              placeholder="Title"
              value={draft.title}
              onChange={(e) => edit({ ...draft, title: e.target.value })}
            />
            {draft.kind === 'milestone' ? (
              <DatePicker
                label="Target date"
                value={draft.body}
                onChange={(body) => edit({ ...draft, body })}
              />
            ) : (
              <Input
                aria-label="Content"
                value={draft.body}
                placeholder={draft.kind === 'link' ? 'URL' : 'Notes'}
                onChange={(e) => edit({ ...draft, body: e.target.value })}
              />
            )}
          </div>
        </DraftDialog>
      )}
    </div>
  )
}

const mentions = [
  ...projects.map((p) => ({ label: p.title, kind: 'project', href: '#tracking' })),
  ...['Maya Chen', 'Leo Tran', 'Eva Park'].map((label) => ({ label, kind: 'person', href: '#views' })),
  { label: 'Review checkout errors', kind: 'task', href: '#commands' },
]
function WritingExample() {
  const [text, set] = useState(
    '## Weekly review\n\nThe pilot is ready for **final checks**.\n\n- [ ] Confirm the rollout date',
  )
  return (
    <RichTextEditor
      label="Sample notes"
      value={text}
      onChange={set}
      mentions={mentions}
      templates={writingTemplates}
    />
  )
}
const mapNodes = [
  'Storefront',
  'Search',
  'Orders',
  'Payments',
  'Delivery',
  'Accounts',
  'Support',
  'Review',
].map((label, index) => ({
  id: label,
  label,
  group: index < 4 ? 'Apps' : 'Teams',
  branch: index < 4 ? 'Services' : 'Owners',
  icon: index < 4 ? Box : Layers,
  color: index < 4 ? '#b59bff' : '#74d9bd',
}))
const mapLinks = mapNodes.slice(1).map(({ id }, i) => ({ from: mapNodes[i].id, to: id }))
const releaseStages = [
  { name: 'Apps', color: '#b59bff' },
  { name: 'Teams', color: '#74d9bd' },
]
function ConnectionExample() {
  const [handedOff, handOff] = useState(false)
  const [node, pick] = useState<string>()
  const [drill, showFlow] = useState(false)
  const edges = mapLinks.filter((l) => l.from === node || l.to === node)
  const peers = new Set(edges.flatMap((l) => [l.from, l.to]))
  const [priorities, prioritize] = useState(['Website', 'Mobile', 'Desktop'])
  const [lane, setLane] = useState(0)
  const [selected, select] = useState('')
  const [step, setStep] = useState('')
  const [topic, setTopic] = useState('')
  const [route, selectRoute] = useState('')
  const [positions, move] = useState<Record<string, [number, number]>>({
    start: [30, 120],
    process: [335, 120],
    finish: [640, 120],
  })
  const [placed, choosePlaced] = useState('process')
  const sources = [
    {
      id: 'calendar',
      label: 'Calendar',
      icon: <ClipboardList />,
      targets: ['home', 'notes'],
      outbound: { id: 'example', target: 'home', phase: 'sending' },
      state: 'connected',
    },
    { id: 'issues', label: 'Issues', icon: <Box />, targets: ['tasks', 'home'], state: 'available' },
    { id: 'chat', label: 'Chat', icon: <PenLine />, targets: ['tasks', 'notes'], state: 'planned' },
  ] as const
  const destinations = [
    { id: 'home', label: 'Home', icon: <Layers /> },
    { id: 'tasks', label: 'Tasks', icon: <ClipboardList /> },
    { id: 'notes', label: 'Notes', icon: <PenLine /> },
  ]
  return (
    <>
      <ConnectionMap
        sources={sources}
        destinations={destinations}
        selected={selected}
        onSelect={(id) => select(id === selected ? '' : id)}
      />
      <ConnectionMap
        label="Automation routes"
        columns={['Apps', 'AI agent', 'Automation', 'Output']}
        sources={[
          {
            id: 'agenda',
            label: 'Calendar',
            state: 'connected',
            icon: <ClipboardList />,
            targets: ['prep', 'daily', 'notes'],
          },
          { id: 'work', label: 'Projects', state: 'connected', icon: <Box />, targets: ['daily'] },
        ]}
        steps={[
          {
            id: 'prep',
            via: { id: 'assistant', label: 'Assistant', icon: <Layers /> },
            label: 'Meeting prep',
            caption: 'Running',
            signal: 'running',
            icon: <Network />,
            targets: ['review'],
          },
          {
            id: 'daily',
            via: { id: 'writer', label: 'Writer', icon: <PenLine /> },
            label: 'Daily digest',
            caption: 'Paused',
            signal: 'paused',
            icon: <Layers />,
            targets: ['summary'],
          },
        ]}
        destinations={[
          { id: 'review', label: 'Review', icon: <PenLine /> },
          { id: 'summary', label: 'Briefing', icon: <ClipboardList /> },
          { id: 'notes', label: 'Notes', icon: <Layers /> },
        ]}
        selected={route}
        onSelect={(id) => selectRoute(id === route ? '' : id)}
      />
      <ConnectionMap
        label="Movable route"
        sources={[
          {
            id: 'start',
            label: 'Input',
            state: 'connected',
            flowing: false,
            icon: <Box />,
            targets: ['process'],
          },
        ]}
        steps={[{ id: 'process', label: 'Review', icon: <PenLine />, targets: ['finish'], signal: 'active' }]}
        destinations={[{ id: 'finish', label: 'Summary', icon: <Layers /> }]}
        positions={positions}
        onMove={(id, point) => move((prev) => ({ ...prev, [id]: point }))}
        selected={placed}
        onSelect={choosePlaced}
      />
      <ReorderList
        label="Release priorities"
        items={priorities}
        itemLabel={(item) => item}
        onMove={prioritize}
      >
        {(item, i, handle) => (
          <div className="line">
            {handle}
            {i + 1}. {item}
          </div>
        )}
      </ReorderList>
      <KanbanBoard
        label="Release board"
        onMove={(_, to) => setLane(to)}
        columns={['Backlog', 'Doing', 'Review', 'Done'].map((label, i) => ({
          label,
          icon: <Box />,
          items:
            lane === i
              ? [
                  {
                    id: 'website',
                    label: 'Website release',
                    content: <Button onClick={() => setLane((lane + 1) % 4)}>Move website release</Button>,
                  },
                ]
              : [],
        }))}
      />
      <ProcessSankey
        label="Release flow"
        selected={step}
        onSelect={setStep}
        icons={[<PenLine />, <ClipboardList />, <Box />]}
        layout={processLayout(
          [
            { label: 'Changes', color: '#9997f8' },
            { label: 'Validation', color: '#7bb5e9' },
            { label: 'Released', color: '#62c6ad' },
          ],
          [
            { id: 'a', source: 'Web', steps: ['Validation', 'Released'] },
            {
              id: 'b',
              source: 'Mobile',
              steps: ['Validation'],
              stop: { label: 'Pending', color: '#efb375' },
            },
          ],
        )}
      />
      <ConnectionMap
        label="Release checks"
        hub={{ id: 'release', label: 'Release', icon: <Box /> }}
        nodes={[
          { id: 'tests', label: 'Tests', icon: <ClipboardList />, tone: 'positive' },
          { id: 'docs', label: 'Documentation', icon: <PenLine />, tone: 'warning' },
          { id: 'delivery', label: 'Delivery', icon: <Layers /> },
        ]}
        selected={topic}
        onSelect={(id) => setTopic(id === 'release' || id === topic ? '' : id)}
      />
      <div id="radial-example" style={{ height: 480 }}>
        <RadialMap
          detailDepth={drill ? 1 : undefined}
          detailSankey={drill}
          flowKind={(id) =>
            id === 'Payments' ? { label: 'Service', icon: Box } : { label: 'Stage', icon: Layers }
          }
          keepOverview={drill}
          nodes={
            drill
              ? mapNodes.filter((n) => peers.has(n.id))
              : handedOff
                ? [
                    ...mapNodes,
                    {
                      id: 'Payments owner',
                      label: 'Payments owner',
                      group: 'Teams',
                      branch: 'Owners',
                      color: releaseStages[1].color,
                    },
                  ]
                : mapNodes
          }
          transfers={drill ? undefined : { stages: releaseStages }}
          links={
            drill ? edges : handedOff ? [...mapLinks, { from: 'Payments', to: 'Payments owner' }] : mapLinks
          }
          selected={node}
          onSelect={(id) => {
            pick(id)
            if (!id) showFlow(false)
          }}
          label="Release map"
          renderHint={(id) => <strong>{id}</strong>}
        />
      </div>
      <Button
        variant="quiet"
        onClick={() => {
          pick(drill ? undefined : 'Payments')
          showFlow(!drill)
        }}
      >
        {drill ? 'Release overview' : 'Focus Payments in Sankey'}
      </Button>
      <Button variant="quiet" disabled={drill} onClick={() => handOff(!handedOff)}>
        {handedOff ? 'Reset handoff' : 'Send Payments to Teams'}
      </Button>
    </>
  )
}

export function WorkspaceExamples() {
  const [version, reset] = useState(0)
  return (
    <div key={version}>
      {(
        [
          ['views', 'Views and filters', Layers, ExampleViews],
          ['writing', 'Rich text', PenLine, WritingExample],
          ['tracking', 'Project tracking', ClipboardList, TrackingExample],
          ['connections', 'Connection map', Network, ConnectionExample],
        ] as const
      ).map(([id, label, Icon, Demo]) => (
        <Panel key={id} id={id} aria-label={label} className="wx-example">
          <div className="line lib-head">
            <Icon />
            <h2>{label}</h2>
            {id === 'views' && (
              <Button variant="quiet" className="end" onClick={() => reset(version + 1)}>
                <RotateCcw /> Reset samples
              </Button>
            )}
          </div>
          <div className="pane wx-pad">
            <Demo />
          </div>
        </Panel>
      ))}
    </div>
  )
}
