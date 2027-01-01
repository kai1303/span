import { AutomationModes } from './AutomationModes'
import { loadingConnection } from './appConnections'
import { ConnectionStatus } from './ConnectionStatus'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowRight, Check, ListFilter, SlidersHorizontal, X } from 'lucide-react'
import {
  Button,
  ConnectionMap,
  TooltipLink,
  Dropdown,
  MotionButton,
  Switcher,
  ViewTabs,
  useControlMotion,
  EmptyState,
} from '../../design-system'
import { useIntegrationSetup } from './useIntegrationSetup'
import {
  availability,
  catalog,
  categories,
  filterIntegrations,
  type Availability,
  type Category,
} from './integrationCatalog'
import { IntegrationLogo } from './IntegrationLogo'
import type { RecordItem } from '../../workspace'
import { Automations, useAutomationBoard } from './Automations'
import { overviewRoutes } from './automationRoutes'
import { automationNodes } from './AutomationDiagram'
import { defaultAgent, type AgentId } from './agents'
import { AgentConnections } from './AgentConnections'
import { AiSync } from './AiSync'
import { Outbox } from './Outbox'
import { InfrastructureSetup } from './InfrastructureSetup'
import { isContributor } from './identity'
import { example } from './repository'
import { useOutbound } from './useOutbound'
import { type Queue, active as inProgress } from './publishing'
import { RepositorySettings } from './RepositorySettings'
import './integrations.css'

const targets = {
  Operations: workspaceGlyphs.services,
  Home: workspaceGlyphs.home,
  Calendar: workspaceGlyphs.calendar,
  'My tasks': workspaceGlyphs.tasks,
  Projects: workspaceGlyphs.projects,
  Delivery: workspaceGlyphs.roadmap,
  Documents: workspaceGlyphs.documents,
  Team: workspaceGlyphs.team,
  Insights: workspaceGlyphs.insights,
}
const destinationColors: Record<string, string> = {
  Operations: '#e7a484',
  Home: '#74d5bd',
  Calendar: '#b4a0ff',
  'My tasks': '#83b5ff',
  Projects: '#ffae8c',
  Delivery: '#71d5ec',
  Documents: '#e7bc7b',
  Team: '#88dba0',
  Insights: '#ee98cf',
}
const views = ['My integrations', 'All'] as const
const layouts = ['Cards', 'List'] as const
type App = (typeof catalog)[number]
export function Integrations({
  items: records,
  save,
  repositories,
}: {
  repositories?: boolean
  items: RecordItem[]
  save: (item: RecordItem) => Promise<void>
}) {
  const queue = useOutbound<Queue>()
  function outgoing(item: App) {
    if (!queue.data || queue.error || !connections[item.id]?.connected) return
    const job =
      queue.data.jobs.find((j) => j.provider === item.id) ??
      queue.data.history.find((j) => j.provider === item.id)
    if (!job) return
    const target = ['googlecalendar', 'googlemeet'].includes(job.provider)
      ? 'Calendar'
      : ['googledrive', 'notion'].includes(job.provider) ||
          (job.provider === 'gmail' &&
            records.find((record) => record.id === job.record)?.kind === 'document')
        ? 'Documents'
        : ['grafana', 'pagerduty'].includes(job.provider)
          ? 'Operations'
          : 'My tasks'
    const phase =
      job.phase === 'sent'
        ? ('sent' as const)
        : inProgress(job)
          ? job.phase === 'sending'
            ? ('sending' as const)
            : ('queued' as const)
          : ('failed' as const)
    return { id: job.id, target, phase, only: !incoming(item).includes(target) }
  }
  const { connections, app, open, dialog } = useIntegrationSetup()
  const [syncOpen, showSync] = useState(() => !example && location.hash === '#/integrations?view=review')
  const [view, changeView] = useState<(typeof views)[number]>('All')
  const [category, changeCategory] = useState<Category>('All apps')
  const [filter, setFilter] = useState<Availability>('Any status')
  const [layout, setLayout] = useState<(typeof layouts)[number]>('Cards')
  const [destination, select] = useState('')
  const [agent, showAgent] = useState<AgentId>()
  const [chosen, chooseAgent] = useState(defaultAgent)
  const { reveal, interactive, update } = useControlMotion()
  const mine = view === 'My integrations'
  const items = filterIntegrations(connections, mine, category, filter)
  const board = useAutomationBoard(syncOpen || !!app || !!agent, !example)
  const routes = overviewRoutes(
    board.data,
    items.map((a) => a.id),
  )
  const { steps, destinations: outputs } = automationNodes(routes, chosen, board.busy || board.pending)
  const output = outputs.find((o) => o.id === destination)?.id ?? ''
  const incoming = (item: App): readonly string[] => connections[item.id]?.targets ?? item.targets
  const targetsFor = (item: App) => {
    const out = outgoing(item)
    return out?.only ? [...incoming(item), out.target] : incoming(item)
  }
  const destinations = Object.entries(targets).filter(([id]) =>
    items.some((item) => targetsFor(item).some((t) => t === id)),
  )
  const selected = destinations.some(([id]) => id === destination) ? destination : ''
  const visible = selected ? items.filter((item) => targetsFor(item).some((t) => t === selected)) : items
  function reset(next: typeof view) {
    changeView(next)
    changeCategory('All apps')
    setFilter('Any status')
    select('')
  }
  return (
    <motion.div {...reveal} className="ic-page">
      <ViewTabs
        label="Integrations"
        tabs={views.map((key) => ({ key, label: key }))}
        value={view}
        onChange={(next) => {
          if (next !== view) reset(next)
        }}
        panelId="ic-view"
      >
        <div className="line end">
          {!example && (
            <TooltipLink
              className="pill"
              hint="Manage local repositories"
              href="#/integrations?view=repositories"
            >
              <TwoToneIcon {...workspaceGlyphs.folder} size="auto" /> Repositories
            </TooltipLink>
          )}
          {!example && (
            <AiSync
              open={syncOpen}
              show={showSync}
              items={records}
              save={save}
              setup={(id) => open(catalog.find((entry) => entry.id === id))}
            />
          )}
          {!example && <Outbox items={records} queue={queue} />}
          {filter !== 'Any status' && (
            <Button
              variant="quiet"
              onClick={() => {
                setFilter('Any status')
                select('')
              }}
            >
              {filter} <X />
            </Button>
          )}
          {!mine && (
            <Dropdown
              label="Filter integrations"
              className="pill icon"
              trigger={<ListFilter />}
              options={availability
                .filter(
                  (v) => !['Available', 'Planned'].includes(v) || catalog.some((c) => !connections[c.id]),
                )
                .map((value) => ({
                  value,
                  label: value,
                  icon: value === filter ? <Check /> : undefined,
                }))}
              onSelect={(value) => {
                setFilter(value)
                select('')
              }}
            />
          )}
          <Dropdown
            label="Display options"
            className="pill icon"
            trigger={<SlidersHorizontal />}
            options={layouts.map((value) => ({
              value,
              label: value,
              icon: value === layout ? <Check /> : undefined,
            }))}
            onSelect={setLayout}
          />
        </div>
      </ViewTabs>
      <div id="ic-view" className="ic-content" role="tabpanel" aria-label={view}>
        {!example &&
          !isContributor &&
          (category === 'All apps' || category === 'Operations') &&
          !destination && (
            <InfrastructureSetup
              mine={mine}
              filter={filter}
              grafana={connections.grafana?.connected}
              openGrafana={() => open(catalog.find((item) => item.id === 'grafana'))}
            />
          )}
        <AutomationModes board={board}>
          {items.length > 0 && (
            <ConnectionMap
              columns={['Apps', 'AI agent', 'Automation', 'Output']}
              steps={steps}
              sources={items.map((item) => {
                const connection = connections[item.id]
                return {
                  id: item.id,
                  label: item.name,
                  caption: connection?.state === 'Needs attention' ? connection.state : undefined,
                  icon: <IntegrationLogo id={item.id} />,
                  color: item.id === 'github' ? '#b69aff' : item.color,
                  flowing: connection?.state === 'Connected',
                  targets: [
                    ...targetsFor(item),
                    ...routes.filter((r) => r.inputs.includes(item.id)).map((r) => r.id),
                  ],
                  outbound: outgoing(item),
                  hint:
                    connection?.state === loadingConnection
                      ? item.name
                      : item.name + ' · ' + (connection?.state ?? 'Planned'),
                  state: connection?.connected ? 'connected' : connection ? 'available' : 'planned',
                  pending: connection?.syncing,
                }
              })}
              destinations={[
                ...outputs,
                ...destinations.map(([id, glyph]) => ({
                  id,
                  label: id,
                  icon: <TwoToneIcon {...glyph} size="auto" />,
                  color: destinationColors[id],
                  hint: 'Filter by ' + id,
                })),
              ]}
              selected={output || selected}
              onSelect={(id) => {
                const via = steps.find((step) => step.via.id === id)?.via
                if (via) return showAgent(via.group)
                const route = routes.find((r) => r.id === id)
                if (route) {
                  if (route.signal === 'running') showSync(true)
                  else if (!board.busy && !board.pending) {
                    if (route.rule) board.edit(route.rule)
                    else if (route.template) board.create(route.template)
                  }
                  return
                }
                const target = items.find((item) => item.id === id)
                if (target) open(target)
                else select(destination === id ? '' : id)
              }}
            />
          )}
          {items.length > 0 && (
            <div className="line ic-key">
              {!!routes.length && (
                <span data-kind={board.data?.rules.length ? 'automation' : 'preview'}>
                  {board.data?.rules.length ? 'AI automations' : 'Template previews'}
                </span>
              )}
              {items.some(outgoing) && <span data-kind="outbound">← Outbound</span>}
              {items.some((item) => connections[item.id]?.connected) && (
                <span data-kind="connected">Connected</span>
              )}
              {items.some((item) => connections[item.id] && !connections[item.id]?.connected) && (
                <span>Available</span>
              )}
              {items.some((item) => !connections[item.id]) && <span data-kind="planned">Planned</span>}
            </div>
          )}
        </AutomationModes>
        {!example && (
          <>
            <AgentConnections
              mine={mine}
              active={agent}
              show={showAgent}
              chosen={chosen}
              choose={chooseAgent}
            />
            <Automations
              board={board}
              review={() => showSync(true)}
              selected={output}
              clear={() => select('')}
            />
          </>
        )}
        <Switcher
          fit
          className="ic-categories"
          label="Integration categories"
          options={categories}
          value={category}
          onChange={(value) => {
            changeCategory(value)
            select('')
          }}
          panelId="ic-apps"
        />
        {selected && (
          <Button variant="pill" className="ic-destination" onClick={() => select('')}>
            {selected} <X />
          </Button>
        )}
        <motion.div
          {...update}
          key={view + category + layout + destination + filter}
          id="ic-apps"
          role="tabpanel"
          aria-label={category}
          className="ic-apps"
          data-layout={layout}
        >
          {visible.map((item) => {
            const connection = connections[item.id]
            return (
              <MotionButton
                {...interactive}
                className="ic-app"
                key={item.id}
                onClick={() => open(item)}
                aria-haspopup="dialog"
              >
                <span className="line ic-app-head">
                  <IntegrationLogo id={item.id} />
                  <small className="end" data-connected={connection?.connected}>
                    <ConnectionStatus state={connection?.state ?? 'Planned'} />
                  </small>
                </span>
                <span className="ic-app-name">{item.name}</span>
                <span className="ic-desc">{item.description}</span>
                <span className="line ic-route">
                  {item.source} <ArrowRight />
                  {incoming(item).join(' · ')}
                </span>
              </MotionButton>
            )
          })}
          {!visible.length && (
            <EmptyState variant="page">
              <p role="status">
                {mine && category === 'All apps'
                  ? Object.values(connections).some((c) => c.state === loadingConnection)
                    ? 'Checking connections…'
                    : Object.values(connections).some((c) => c.state === 'Unavailable')
                      ? 'Could not load connections.'
                      : 'No connected apps yet.'
                  : 'No integrations match these filters.'}
              </p>
              <Button variant="pill" onClick={() => reset('All')}>
                Browse all integrations
              </Button>
            </EmptyState>
          )}
        </motion.div>
      </div>
      {dialog}
      {!example && repositories && <RepositorySettings />}
    </motion.div>
  )
}
