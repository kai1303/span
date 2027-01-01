import { canInvestigateIssue, investigationDraft } from './agentIssue'
import { useRepositoryGraph } from '../domains/workspace/useRepositoryGraph'
import { DevelopmentProvider, useDevelopmentSource } from '../domains/workspace/developmentSource'
import { InfrastructureProvider, useMonitoring } from '../domains/operations/Monitoring'
import { RecommendationContext } from '../domains/workspace/Recommendation'
import { ReadingProvider } from '../readingView'
import { BlogLibrary } from '../domains/workspace/blogs/BlogLibrary'
import type { AskGraph, QuestionNode } from '../domains/workspace/graphQuestion'
import { MoveSession, useMoveSession } from '../domains/insights/moveSession'
import { SpanLoading } from '../design-system/SpanLoading'
import { Button, Notice, Toaster, toast, notifyTask } from '../design-system/primitives'
import { askSnapshot } from './askSnapshot'
import { OffboardingPage } from '../domains/people/offboarding/OffboardingPage'
import { OnboardingPage } from '../domains/people/onboarding/OnboardingPage'
import { HiringPage } from '../domains/hiring/HiringPage'
import { hiringBrief } from '../domains/hiring/hiringBrief'
import { hiringReferences } from '../domains/hiring/graphReferences'
import { isHiring } from '../domains/hiring/model'
import { useEffect, useState, useMemo, useRef } from 'react'
import { AnimatePresence } from 'motion/react'
import { useViewMotion } from '../design-system/useViewMotion'
import { Detail } from '../editor/Detail'
import { TicketModal } from '../editor/TicketModal'
import { useDrafts } from '../editor/useDrafts'
import { RecordInteractions } from '../collections/RecordInteractions'
import { Editor } from '../editor/Editor'
import { dateKey } from '../design-system/dates'
import { askAgent } from './agentClient'
import { example, endpoint } from '../domains/workspace/repository'
import { type RecordItem } from '../workspace'
import { useWorkspace } from './useWorkspace'
import { IntegrationGuide } from '../domains/workspace/IntegrationGuide'
import { contributorPages } from './contributorNavigation'
import { SectionViews, sectionViews } from './SectionViews'
import { useNavigation } from './useNavigation'
import { deploymentPreset } from '../domains/operations/deployments'
import { operational } from '../domains/operations/domain'
import { setupEntry, type WorkspaceRole } from './entry'
import { Inbox } from '../domains/workspace/inbox/Inbox'
import { useInbox } from '../domains/workspace/inbox/useInbox'
import { NotificationBell } from '../domains/workspace/NotificationBell'
import { Header } from './Header'
import { peopleSummary } from './peopleSummary'
import { scanPrompt } from './journeyCommand'
import { scanJourneys } from '../domains/people/journeyScan'
import { FactoryScope } from '../domains/factory/FactoryScope'
import { WorkspaceAgent } from './WorkspaceAgent'
import { Sidebar } from './Sidebar'
import { Search } from './Search'
import { SearchPage } from '../domains/workspace/search/SearchPage'
import { useSearchHistory } from '../domains/workspace/search/history'
import { growthPath, entryTab } from '../domains/people/growth/queries'
import { PageContent } from './Page'
import './shell.css'
import './forms.css'

function useClock() {
  const [now, tick] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 30000)
    return () => clearInterval(timer)
  }, [])
  return now
}

export function App({ role }: { role: WorkspaceRole }) {
  const workspace = useWorkspace()
  const setupKey = `span.${role}.integration-guide.v1`
  const [guide, showGuide] = useState(() => {
    if (!setupEntry(role, example, location.hash)) return false
    try {
      return !localStorage.getItem(setupKey)
    } catch {
      return true
    }
  })
  useEffect(() => {
    if (!guide) return
    function leave() {
      if (!setupEntry(role, example, location.hash)) showGuide(false)
    }
    window.addEventListener('hashchange', leave)
    return () => window.removeEventListener('hashchange', leave)
  }, [guide, role])
  function finish() {
    showGuide(false)
    try {
      localStorage.setItem(setupKey, 'done')
    } catch {
      // Continue even when the browser blocks preferences.
    }
  }
  if (guide && !workspace.error) {
    if (!workspace.snapshot) return <SpanLoading label="Opening Span" fullScreen />
    if (!workspace.snapshot.revision && !workspace.old)
      return <IntegrationGuide roleLabel={role.toUpperCase()} finish={finish} />
  }
  return (
    <ReadingProvider>
      <Workspace role={role} workspace={workspace} />
    </ReadingProvider>
  )
}

function Workspace({ role, workspace }: { role: WorkspaceRole; workspace: ReturnType<typeof useWorkspace> }) {
  const moves = useMoveSession()
  const {
    loadSamples,
    snapshot,
    old,
    busy,
    error,
    reload,
    migrate,
    write,
    addProject,
    addTask,
    saveNotifications,
    updates,
  } = workspace
  // Keep private applications out of global search, Inbox, reports and agent inputs.
  const generalItems = useMemo(() => snapshot?.data.items.filter((r) => !isHiring(r)), [snapshot?.data.items])
  const general = useMemo(
    () => snapshot && generalItems && { ...snapshot.data, items: generalItems },
    [snapshot, generalItems],
  )
  const items = general?.items ?? []
  const hires = useMemo(
    () => new Set(snapshot?.data.items.flatMap((r) => (r.candidate?.memberId ? [r.candidate.memberId] : []))),
    [snapshot?.data.items],
  )
  const localAgent = useRef<(text: string) => void>(null)
  const scanStatus = () => localAgent.current?.(scanPrompt)
  const nav = useNavigation(role)
  const { page, list, preview, editing, edit, close, go, open, create } = nav
  const graphHiring = useMemo(
    () =>
      role === 'em' && list.key === 'knowledge' && snapshot ? hiringReferences(snapshot.data.items) : undefined,
    [role, list.key, snapshot?.data.items],
  )
  const hiring = page.key === 'hiring' && role === 'em'
  const id = hiring ? undefined : nav.id
  const surface = useViewMotion(id ? 'hidden' : list.key, 'page')
  const ticketId = nav.ticket?.id
  const drafts = useDrafts(ticketId ?? id ?? list.inboxId, write)
  const clock = useClock()
  const item = items.find((r) => r.id === id)
  const ticket = ticketId ? items.find((r) => r.id === ticketId) : undefined
  const opened = ticket?.id ?? item?.id
  const searchHistory = useSearchHistory(opened)
  const demoDay = items.find((r) => r.id === 'stand')?.start
  const now = example && demoDay ? new Date(demoDay + 'T09:40') : clock
  const today = dateKey(now)
  const people = useMemo(
    () =>
      role === 'em' && page.group === 'People' && snapshot && generalItems
        ? peopleSummary(snapshot.data.items, generalItems, today, hires)
        : undefined,
    [role, page.group, snapshot?.data.items, generalItems, today, hires],
  )
  const section = sectionViews(role, list, people?.counts)
  const createFromList: typeof create = (kind, preset) =>
    create(
      kind,
      kind === 'deployment' && list.key === 'deployments' && !preset
        ? deploymentPreset(list.deploymentQuery, items, now.getTime())
        : preset,
    )
  const inbox = useInbox(
    general,
    today,
    clock.getTime(),
    saveNotifications,
    page.key === 'home' || page.key === 'inbox' ? page.key : undefined,
    now.getTime(),
  )
  const tracking =
    page.group === 'Operations' ||
    (page.key === 'metrics' && new URLSearchParams(page.insightQuery).get('view') === 'dora')
  const pollInterval = tracking ? 60000 : general?.actions?.length ? 15 * 60000 : 0
  useEffect(() => {
    if (!pollInterval || example || editing || busy || (id && page.key !== 'services') || ticketId) return
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    const timer = setInterval(refresh, pollInterval)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [pollInterval, editing, busy, id, page.key, ticketId, reload])
  const monitoring = useMonitoring(
    items,
    editing || busy || ticketId ? undefined : snapshot?.revision,
    reload,
    example ? now.getTime() : undefined,
    inbox.briefing.claims,
  )
  const unreadCount = inbox.unread.length
  useEffect(() => {
    const badge = unreadCount ? `(${unreadCount}) ` : ''
    document.title = badge + (item?.title ?? page.label) + ' · Span'
  }, [page, item, unreadCount])
  useEffect(() => {
    const channel = updates.current
    if (!channel) return
    channel.onmessage = ({ data }) => {
      // Every confirmed write can affect the bell. Only watched task edits also need a toast.
      void reload()
      if (!data) return
      const changed = items.find((item) => item.id === data && item.kind === 'issue')
      if (changed && changed.watching !== false) toast.info('Task changed in another tab · ' + changed.title)
    }
    return () => {
      channel.onmessage = null
    }
  }, [items, updates, reload])
  const openRecord = (record: RecordItem) => (operational(record.kind) ? open(record) : preview(record))
  const [questionNode, pinNode] = useState<QuestionNode & { page: typeof page }>()
  const repositories = useRepositoryGraph(
    (page.key === 'knowledge' && page.topologyQuery === undefined) ||
      page.key === 'search' ||
      (!!questionNode && questionNode.page.topologyQuery === undefined),
  )
  const development = useDevelopmentSource(
    items,
    now.getTime(),
    ['knowledge', 'search', 'home'].includes(page.key) ||
      page.topologyQuery !== undefined ||
      !!questionNode ||
      item?.kind === 'issue' ||
      ticket?.kind === 'issue' ||
      (role === 'ic' && ['pull-requests', 'waiting-on', 'impact', 'inbox'].includes(list.key)),
    example ? () => now.getTime() : Date.now,
    !!repositories?.length,
  )
  const canInvestigate = useMemo(() => canInvestigateIssue(ticket ?? item, items), [ticket, item, items])
  const investigateIssue = canInvestigate
    ? () => {
        const current = ticket ?? item
        if (!current) return
        if (!moves.agentDraft.current?.(investigationDraft(current), true)) {
          toast.info('Finish your current chat or clear the draft before investigating.')
          return
        }
        if (ticket) open(ticket)
      }
    : undefined
  const askGraph: AskGraph = (prompt, node) => {
    if (!moves.agentDraft.current?.(prompt, true)) {
      toast.info('Finish your current chat or clear the draft before asking another question.')
      return
    }
    if (node) pinNode({ ...node, page })
  }
  function checkDrafts(ids: string[]) {
    for (const row of items)
      if (ids.includes(row.id)) {
        const draft = drafts.forRecord(row)
        if (draft.saving || draft.error) throw Error('Finish editing these records before changing the plan.')
      }
  }
  const recommendations = {
    applyScenario: async (...args: Parameters<typeof workspace.approveScenario>) => {
      const [plan] = args
      checkDrafts([plan.project, ...plan.defer, ...plan.include, ...plan.remove, ...plan.add])
      try {
        await workspace.approveScenario(...args)
      } catch (error) {
        await reload()
        throw error
      }
    },
    briefing: inbox.briefing,
    reload,
    undo: async (actionId: number, revision: number, version?: number) => {
      const receipt = version === undefined && snapshot?.data.actions?.find((r) => r.id === actionId)
      if (receipt && receipt.field === 'scenario' && Array.isArray(receipt.before))
        checkDrafts(receipt.before.map((e) => e.id))
      const record = receipt && items.find((r) => r.id === receipt.record)
      if (record) {
        const draft = drafts.forRecord(record)
        if (draft.saving || draft.error) throw Error('Finish editing this record before undoing the change.')
      }
      try {
        await workspace.undoAction(actionId, revision, version)
      } catch (error) {
        await reload()
        throw error
      }
    },
    items,
    today,
    revision: snapshot?.revision,
    open: openRecord,
    now,
    execute: async (...args: Parameters<typeof workspace.executeRecommendation>) => {
      const action = args[1]
      if (action.kind === 'update') {
        const draft = drafts.forRecord(action.row)
        if (draft.saving || draft.error) throw Error('Finish editing this record before applying the change.')
      }
      try {
        return await workspace.executeRecommendation(...args)
      } catch (error) {
        await reload()
        throw error
      }
    },
  }
  function showBriefing() {
    go('home')
    if (page.key === 'home' && !id) {
      const panel = document.getElementById('daily-briefing')
      panel?.focus({ preventScroll: true })
      panel?.scrollIntoView({ block: 'start' })
    }
  }
  const bell = snapshot && (
    <NotificationBell showBriefing={showBriefing} inbox={inbox} today={today} open={openRecord} />
  )
  const actions = { items, open, preview, previewId: ticket?.id, edit, href: nav.href, save: write }
  const failed = drafts.failed
  async function save(r: RecordItem) {
    // Imported profiles can have no update timestamp until their first edit.
    const creating = !r.updated && !snapshot?.data.items.some((item) => item.id === r.id)
    await notifyTask(write(r), {
      loading: 'Saving…',
      success: creating ? 'Created ' + r.title : 'Changes saved',
      error: 'Could not save changes',
    })
    if (
      !ticket &&
      item?.kind === 'person' &&
      r.kind === 'growth' &&
      r.people?.[0] === item.id &&
      page.memberTab !== 'one-on-ones'
    )
      go(growthPath(item.id, entryTab(r)))
    if (creating && ['person', 'project', 'objective', 'stakeholder', 'service'].includes(r.kind)) open(r)
  }
  async function remove(r: RecordItem) {
    await notifyTask(write(r, true), {
      loading: 'Deleting…',
      success: 'Deleted',
      error: 'Could not delete record',
    })
    if (ticketId === r.id) close()
    if (id === r.id) nav.back()
  }
  const content = (
    <div className="dm app em">
      <Sidebar
        items={items}
        now={now.getTime()}
        unread={inbox.unread.length}
        role={role}
        page={page}
        shown={nav.drawer}
        close={close}
        search={nav.find}
        create={() => create('issue')}
      />
      <main className="pane">
        {!item && (!['inbox', 'search'].includes(page.key) || !snapshot) && (
          <Header role={role} page={page} show={() => nav.show(true)} create={createFromList}>
            {bell}
          </Header>
        )}
        {failed && failed.item.id !== id && failed.item.id !== ticket?.id && (
          <Notice role="alert">
            <span className="clip">Unsaved edits to {failed.item.title}</span>
            <Button variant="pill" onClick={() => openRecord(failed.item)}>
              Review
            </Button>
          </Notice>
        )}
        {error && (
          <Notice role="alert">
            {error}
            <Button variant="pill" onClick={reload}>
              Reload
            </Button>
          </Notice>
        )}
        {old && (
          <Notice>
            Existing records found in this browser.
            <Button variant="pill" disabled={busy} onClick={migrate}>
              Import to ClickHouse
            </Button>
          </Notice>
        )}
        <div
          key={section?.panelId ?? list.key}
          ref={list.blogArticle ? undefined : surface}
          className="scroll"
          hidden={!!id}
        >
          <RecordInteractions {...actions}>
            {list.key === 'search' && snapshot ? (
              <SearchPage
                revision={snapshot.revision}
                input={nav.searchField}
                history={searchHistory}
                show={() => nav.show(true)}
                preview={openRecord}
                {...{ items, opened, open, bell }}
              />
            ) : list.key === 'inbox' && snapshot ? (
              <RecommendationContext.Provider value={recommendations}>
                <Inbox
                  askGraph={askGraph}
                  showBriefing={showBriefing}
                  {...{ inbox, items, drafts, today, open, edit, bell }}
                  show={() => nav.show(true)}
                  selected={list.inboxId}
                  select={nav.selectInbox}
                  enabled={!id && !editing && !ticket && !nav.drawer && !nav.searching}
                />
              </RecommendationContext.Provider>
            ) : (
              <div className="em-content">
                {snapshot ? (
                  <SectionViews section={section}>
                    {list.key === 'offboarding' && role === 'em' ? (
                      <OffboardingPage
                        scanStatus={scanStatus}
                        member={id ? undefined : list.offboardingId}
                        {...{ items, today, save, go }}
                      />
                    ) : list.key === 'onboarding' && role === 'em' ? (
                      <OnboardingPage
                        scanStatus={scanStatus}
                        people={items.filter((r) => r.kind === 'person')}
                        positions={snapshot.data.items.filter((r) => r.kind === 'position')}
                        hires={hires}
                        member={id ? undefined : list.onboardingId}
                        {...{ today, save, go }}
                      />
                    ) : hiring ? (
                      <HiringPage
                        initialView={page.hiringView}
                        ask={askSnapshot(endpoint)}
                        items={snapshot.data.items}
                        id={nav.id}
                        {...{ now, today, save, remove, go }}
                        loadSamples={example ? () => loadSamples(today, 'hiring') : undefined}
                      />
                    ) : (
                      <MoveSession value={moves}>
                        <RecommendationContext.Provider value={recommendations}>
                          <PageContent
                            graphHiring={graphHiring}
                            attention={people?.attention}
                            openArticle={nav.openArticle}
                            writeImpact={workspace.writeImpact}
                            revision={snapshot.revision}
                            briefing={inbox.briefing}
                            askGraph={askGraph}
                            role={role}
                            route={list}
                            loadSamples={() => loadSamples(today, list.key)}
                            page={list.key}
                            open={openRecord}
                            {...{ now, today, items, go, edit, save }}
                            create={createFromList}
                          />
                        </RecommendationContext.Provider>
                      </MoveSession>
                    )}
                  </SectionViews>
                ) : (
                  !id && !error && <SpanLoading label="Loading workspace" />
                )}
              </div>
            )}
          </RecordInteractions>
        </div>
        {id && !item && (
          <div className="em-content" role={snapshot ? 'status' : undefined}>
            {snapshot ? (
              <>
                Record unavailable.{' '}
                <Button variant="pill" onClick={nav.back}>
                  Go back
                </Button>
              </>
            ) : (
              !error && <SpanLoading label="Loading record" />
            )}
          </div>
        )}
        {item && (
          <RecordInteractions key={'detail-' + item.id} {...actions}>
            <Detail
              investigateIssue={investigateIssue}
              draft={drafts.forRecord(item)}
              memberTab={page.memberTab}
              serviceQuery={page.serviceQuery}
              {...{ drafts, now, save, remove }}
              page={page.key}
              show={() => nav.show(true)}
              back={nav.back}
              open={openRecord}
              {...{ items, today, edit, go, create }}
            />
          </RecordInteractions>
        )}
      </main>
      <WorkspaceAgent
        localRef={localAgent}
        scan={role === 'em' && snapshot ? (scope) => scanJourneys(items, today, scope, hires) : undefined}
        preferences={inbox.briefing.preferences}
        hiringStatus={
          hiring && snapshot
            ? (lookup) => hiringBrief(snapshot.data.items, lookup || nav.id, today)
            : undefined
        }
        draftRef={moves.agentDraft}
        onResetContext={() => pinNode(undefined)}
        observationTime={now.getTime()}
        example={example}
        monitoring={role === 'em' && monitoring.status === 'ready' ? monitoring : undefined}
        repositories={repositories}
        graphNode={questionNode && { ...questionNode, monitoring, now: now.getTime(), example }}
        draftTask={(preset) => create('issue', preset)}
        revision={snapshot?.revision}
        updateTask={async ({ task, patch, revision }) => {
          const draft = drafts.forRecord(task)
          if (draft.saving || draft.error) throw Error('Finish editing this record before saving changes.')
          try {
            await write(task, false, patch, revision)
          } catch (error) {
            await reload()
            throw error
          }
        }}
        {...{ page, id, items, today, role }}
        item={item && drafts.forRecord(item).item}
        preview={ticket && drafts.forRecord(ticket).item}
        drawer={nav.drawer}
      />
      <AnimatePresence>
        {ticket && (
          <TicketModal
            investigateIssue={investigateIssue}
            key="record-preview"
            draft={drafts.forRecord(ticket)}
            review={nav.ticket?.review}
            previewRelated={nav.previewRelated}
            parentId={nav.ticket?.parent?.id}
            backToPreview={nav.backToPreview}
            openFullPage={open}
            {...{ items, today, now, close, edit }}
          />
        )}
      </AnimatePresence>
      {nav.searching && (
        <Search
          key={nav.searching}
          quickTasks={nav.searching === 'tasks'}
          recent={searchHistory.ids}
          find={nav.find}
          quick={() => nav.search('tasks')}
          destinations={role === 'ic' ? contributorPages : undefined}
          {...{ items, go, close, open, create }}
          preview={openRecord}
        />
      )}
      {editing && (
        <Editor
          key={editing.id}
          startCatalog={() => create('service')}
          now={now}
          createTask={async (plan) => {
            await notifyTask(addTask(plan), {
              loading: 'Creating task…',
              success: 'Created ' + plan.task.title.trim(),
              error: 'Could not create task',
            })
          }}
          createProject={async (plan) => {
            await notifyTask(addProject(plan), {
              loading: 'Creating project…',
              success: 'Created ' + plan.project.title,
              error: 'Could not create project',
            })
            open(plan.project)
          }}
          ask={(query) => askAgent(endpoint, { page, id, items, item, today }, query)}
          close={ticket ? () => edit(null) : close}
          {...{ items, save, remove }}
          initial={items.find((row) => row.id === editing.id) ?? editing}
        />
      )}
      <Toaster />
    </div>
  )
  return (
    <InfrastructureProvider value={monitoring}>
      <DevelopmentProvider value={{ ...development, repositories }}>
        <FactoryScope enabled={page.key === 'factory' && !id} now={now.getTime()} items={items}>
          <BlogLibrary page={snapshot && list.key}>{content}</BlogLibrary>
        </FactoryScope>
      </DevelopmentProvider>
    </InfrastructureProvider>
  )
}
