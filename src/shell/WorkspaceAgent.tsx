import { atReadingPosition } from './readingPosition'
import { useCurrentView } from '../readingView'
import { agentNames, defaultAgent, type AgentId } from '../domains/workspace/agents'
import { AgentPicker } from '../domains/workspace/AgentPicker'
import { endpoint } from '../domains/workspace/repository'
import { askAgent, chatAccess, loadKnowledge } from './agentClient'
import { replyTask, type TaskPreset } from './agentTask'
import { replyUpdate, type TaskUpdate } from './agentTaskUpdate'
import { TaskUpdateReview } from './TaskUpdateReview'
import { Button } from '../design-system/primitives'
import { useEffect, useMemo, useState, type Ref } from 'react'
import { journeyCommand } from './journeyCommand'
import type { JourneyScan, Scope } from '../domains/people/journeyScan'
import { JourneyReport } from '../domains/people/JourneyReport'
import { hiringCommand } from '../domains/hiring/hiringBrief'
import { AgentEntityList } from '../design-system/replies/AgentEntityCard'
import { agentCards } from './agentCards'
import { describe } from './agentFacts'
import { recordMentions } from './agentEntities'
import { agentSuggestions } from './agentSuggestions'
import { CirclePlus, Pencil } from 'lucide-react'
import { AgentPanel, type CornerMode } from '../design-system/corner'
import { allowTraversal } from './agentGraph'
import { traceLinks } from './traceLinks'
import { readingSource, agentContext, recentRows, type AgentSource } from './agentContext'

export function WorkspaceAgent({
  drawer,
  draftRef,
  localRef,
  scan,
  hiringStatus,
  draftTask,
  updateTask,
  revision,
  preview,
  ...route
}: AgentSource & {
  preview?: AgentSource['item']
  drawer: boolean
  hiringStatus?: (lookup: string) => string
  localRef: Ref<(text: string) => void>
  scan?: (scope: Scope) => JourneyScan
  draftRef: Ref<(text: string, attached?: boolean) => boolean>
  draftTask: (preset: TaskPreset) => void
  updateTask: (review: TaskUpdate) => Promise<void>
  revision?: number
}) {
  const source = readingSource(route, useCurrentView(), preview)
  const [review, showReview] = useState<TaskUpdate>()
  const [mode, setMode] = useState<CornerMode>('closed')
  const [chosen, choose] = useState<AgentId>()
  const agent = chosen ?? defaultAgent()
  const name = agentNames[agent]
  const context = agentContext(source)
  const [links, setLinks] = useState<AgentSource['claims']>([])
  const traceOpen = !!source.item && allowTraversal(source) && (mode === 'open' || mode === 'full')
  useEffect(() => {
    setLinks([])
    if (!traceOpen) return
    const request = new AbortController()
    void loadKnowledge(endpoint, request.signal)
      .then((claims) => {
        if (!request.signal.aborted) setLinks(claims)
      })
      .catch(() => {})
    return () => request.abort()
  }, [traceOpen, source.items, source.id])
  const mentions = useMemo(() => {
    if (mode === 'closed' || mode === 'minimized') return []
    return recordMentions(source)
  }, [mode, source.items, source.item?.id, source.page, source.role, source.view, source.today])
  const list = source.item ? 'Related items' : 'Recent items'
  return (
    <>
      <AgentPanel
        draftRef={draftRef}
        localRef={localRef}
        replyActions={(message) => {
          const update = replyUpdate(message, source.items, endpoint.split('/').at(-1)!)
          if (update) {
            if (!update.changes.length) return <small role="status">Changes applied</small>
            if (revision !== update.revision)
              return <small>Workspace changed. Ask for a fresh preview.</small>
            return (
              <Button variant="quiet" onClick={() => showReview(update)} aria-haspopup="dialog">
                <Pencil /> Review changes
              </Button>
            )
          }
          const preset = replyTask(message, source.items)
          return (
            preset && (
              <Button variant="quiet" onClick={() => draftTask(preset)} aria-haspopup="dialog">
                <CirclePlus /> Review task
              </Button>
            )
          )
        }}
        access={agent === 'codex' ? chatAccess : undefined}
        allowTools={agent === 'codex' ? true : undefined}
        agentLabel={name}
        picker={(pending) => (
          <AgentPicker value={agent} label="Span chat agent" disabled={pending} choose={choose} />
        )}
        mode={drawer ? 'minimized' : mode}
        onChange={(next) => {
          if (next === 'closed') choose(undefined)
          else if (mode === 'closed') choose(agent)
          setMode(next)
        }}
        context={context}
        mentions={mentions}
        welcome={{
          heading: 'Span Agent',
          description: hiringStatus
            ? 'Use “Hiring status for” followed by a candidate name or position title for a local lookup.'
            : agent === 'codex'
              ? undefined
              : name + ' receives your question and attached context.',
          suggestions: mode === 'open' || mode === 'full' ? agentSuggestions(source) : [],
        }}
        placeholder={'Ask ' + name + ' or @mention a record'}
        ask={(query) => askAgent(endpoint, query.attached ? atReadingPosition(source) : source, query, agent)}
        respond={(text) => {
          const scope = journeyCommand(text, source.page.key)
          if (scope) {
            if (!scan) return 'Open the EM workspace to scan saved plans.'
            const report = scan(scope)
            return { summary: 'Journey status · ' + report.today, content: <JourneyReport scan={report} /> }
          }
          if (text === list) {
            const project = describe(source)
            const records = recentRows(source).map((row) => project(row))
            const entities = [...agentCards({ records, today: source.today }).values()]
            return entities.length
              ? { summary: list, content: <AgentEntityList entities={entities} /> }
              : 'No items found.'
          }
          return hiringStatus && hiringCommand.test(text)
            ? hiringStatus(
                text
                  .replace(hiringCommand, '')
                  .trim()
                  .replace(/^for\s+/i, '')
                  .replace(/\?$/, ''),
              )
            : text === 'Trace links'
              ? traceLinks({ ...source, claims: links })
              : undefined
        }}
      />
      {review && (
        <TaskUpdateReview
          review={review}
          revision={revision}
          save={updateTask}
          close={() => showReview(undefined)}
        />
      )}
    </>
  )
}
