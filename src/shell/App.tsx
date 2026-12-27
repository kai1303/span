import { Button, Notice, Toaster, toast, notifyTask } from '../design-system/primitives'
import { useEffect, useState } from 'react'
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
import { useNavigation } from './useNavigation'
import { operational } from '../domains/operations/domain'
import { Header } from './Header'
import { WorkspaceAgent } from './WorkspaceAgent'
import { Sidebar } from './Sidebar'
import { Search } from './Search'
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
export function App() {
  const { loadSamples, snapshot, old, busy, error, reload, migrate, write, addProject, addTask, updates } =
    useWorkspace()
  const nav = useNavigation()
  const { page, list, id, preview, editing, edit, close, go, open, create } = nav
  const surface = useViewMotion(id ? 'hidden' : list.key, 'page')
  const ticketId = nav.ticket?.id
  const drafts = useDrafts(ticketId ?? id, write)
  const clock = useClock()
  const items = snapshot?.data.items ?? []
  const item = items.find((r) => r.id === id)
  const ticket = ticketId ? items.find((r) => r.id === ticketId) : undefined
  const demoDay = items.find((r) => r.id === 'stand')?.start
  const now = example && demoDay ? new Date(demoDay + 'T09:40') : clock
  const today = dateKey(now)
  const tracking =
    page.group === 'Operations' ||
    (page.key === 'metrics' && new URLSearchParams(page.insightQuery).get('view') === 'dora')
  useEffect(() => {
    if (!tracking || example || editing || busy || id || ticketId) return
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    const timer = setInterval(refresh, 60000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [tracking, editing, busy, id, ticketId, reload])
  useEffect(() => {
    document.title = (item?.title ?? page.label) + ' · Span'
  }, [page, item])
  useEffect(() => {
    const channel = updates.current
    if (!channel) return
    channel.onmessage = ({ data }) => {
      const changed = items.find((item) => item.id === data && item.kind === 'issue')
      if (changed && changed.watching !== false) toast.info('Task changed in another tab · ' + changed.title)
    }
    return () => {
      channel.onmessage = null
    }
  }, [items, updates])
  const openRecord = (record: RecordItem) => (operational(record.kind) ? open(record) : preview(record))
  const actions = { items, open, preview, previewId: ticket?.id, edit, href: nav.href, save: write }
  const failed = drafts.failed
  async function save(r: RecordItem) {
    await notifyTask(write(r), {
      loading: 'Saving…',
      success: r.updated ? 'Changes saved' : 'Created ' + r.title,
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
    if (!r.updated && ['person', 'project', 'objective', 'stakeholder'].includes(r.kind)) open(r)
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
  return (
    <div className="dm app em">
      <Sidebar
        page={page}
        shown={nav.drawer}
        close={close}
        search={() => {
          close()
          nav.search(true)
        }}
        create={() => create('issue')}
      />
      <main className="pane">
        {!item && <Header page={page} show={() => nav.show(true)} create={create} />}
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
        <div key={list.key} ref={surface} className="scroll" hidden={!!id}>
          <RecordInteractions {...actions}>
            <div className="em-content">
              {snapshot ? (
                <PageContent
                  route={list}
                  loadSamples={() => loadSamples(today)}
                  page={list.key}
                  open={openRecord}
                  {...{ now, today, items, go, edit, create, save }}
                />
              ) : (
                !error && <small role="status">Loading workspace…</small>
              )}
            </div>
          </RecordInteractions>
        </div>
        {id && !item && (
          <div className="em-content" role="status">
            {snapshot ? (
              <>
                Record unavailable.{' '}
                <Button variant="pill" onClick={nav.back}>
                  Go back
                </Button>
              </>
            ) : (
              'Loading record…'
            )}
          </div>
        )}
        {item && (
          <RecordInteractions key={'detail-' + item.id} {...actions}>
            <Detail
              draft={drafts.forRecord(item)}
              memberTab={page.memberTab}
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
        {...{ page, id, items, today }}
        item={item && drafts.forRecord(item).item}
        drawer={nav.drawer}
      />
      {ticket && (
        <TicketModal
          draft={drafts.forRecord(ticket)}
          review={nav.ticket?.review}
          openFullPage={open}
          {...{ items, today, close, edit }}
        />
      )}
      {nav.searching && <Search {...{ items, go, close, open, create }} preview={openRecord} />}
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
}
