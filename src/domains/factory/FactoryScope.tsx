import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { RecordItem } from '../../workspace'
import type { CornerMode } from '../../design-system/corner'
import type { Section } from './RunDetail'
import type { AnswerDraft } from './clarifications'
import { example } from '../workspace/repository'
import { sessionTrace, reviewFeedback, type Run, type Visit } from './model'
import { useSessionFlow } from './useSessionFlow'
import { useFactory } from './useFactory'

type Scope = ReturnType<typeof useFactory> & {
  now: number
  flow: ReturnType<typeof useSessionFlow>
  items: RecordItem[]
  newChat: RefObject<(() => void) | null>
  session?: { run: Run; mode: CornerMode; visitId?: string; section?: Section }
  resume: (run?: Run, mode?: CornerMode, visitId?: string, section?: Section) => void
  answers: Record<string, AnswerDraft>
  answer: (key: string, draft: AnswerDraft) => void
  revise: (runId: string, revision: number, feedback: string) => Promise<boolean>
}

const FactoryContext = createContext<Scope | null>(null)
export const useFactoryScope = () => useContext(FactoryContext)

// History is workspace-wide. Stage controls and write access stay on the Factory page.
type TaskHistory = Pick<Scope, 'now' | 'flow' | 'error'> & {
  ready: boolean
  show: (open: boolean) => void
  open: (visit: Visit) => void
}
const TaskHistoryContext = createContext<TaskHistory | null>(null)
export const useTaskHistory = () => useContext(TaskHistoryContext)!

// Direct runs can have an entire worker transcript without an archived chat.
// Scope the selection to this history entry so a fresh visit opens the board.
type SavedSelection = { id: string; mode: CornerMode; run?: undefined }
function restoreSelection(): SavedSelection | undefined {
  if (example || new URLSearchParams(location.hash.split('?')[1]).has('run')) return
  const saved = history.state?.factoryTask
  if (typeof saved?.id === 'string' && ['open', 'full', 'minimized'].includes(saved.mode))
    return { id: saved.id, mode: saved.mode }
}

// The ring and Agent share one board revision, write lock and live subscriptions.
export function FactoryScope({
  enabled,
  now,
  items,
  children,
}: {
  enabled: boolean
  now: number
  items: RecordItem[]
  children: ReactNode
}) {
  const [selection, setSession] = useState<Scope['session'] | SavedSelection>(() =>
    enabled ? restoreSelection() : undefined,
  )
  const selectedId = selection?.run ? selection.run.id : selection?.id
  const [historyOpen, showHistory] = useState(false)
  const factory = useFactory(now, enabled, selectedId, historyOpen)
  const flow = useSessionFlow(factory.board?.runs, !!factory.board)
  const newChat = useRef<(() => void) | null>(null)
  // A refresh can reorder rows. Only rebind a selection to the same run.
  const selected = example
    ? selection?.run
    : factory.board?.runs.find((r) => r.id === selectedId && r.stage !== 'discarded')
  // A handoff closes stale details. Keep a requested correction with Coding
  // while it works or returns to the same finding without reaching Testing.
  const session = useMemo<Scope['session']>(() => {
    if (!selected || !selection) return
    if (!selection.run) return { run: selected, mode: selection.mode }
    if (selection.run === selected) return selection
    const sameAttempt = (selection.run.repairs?.length ?? 0) === (selected.repairs?.length ?? 0)
    if (sameAttempt && selection.run.stage === selected.stage) return { ...selection, run: selected }
    const target =
      selection.visitId && sessionTrace([selected]).visits.find((v) => v.id === selection.visitId)
    const retain =
      sameAttempt &&
      target &&
      (target.current ||
        (target.index === 1 &&
          target.attempt === (selected.repairs?.length ?? 0) &&
          reviewFeedback(selected)))
    return {
      run: selected,
      mode: selection.mode,
      visitId: retain ? selection.visitId : undefined,
      section: undefined,
    }
  }, [selection, selected])
  const boardReady = !!factory.board
  useEffect(() => {
    if (!selection || !boardReady) return
    if (
      !selection.run ||
      session?.run.stage !== selection.run.stage ||
      (session?.run.repairs?.length ?? 0) !== (selection.run.repairs?.length ?? 0)
    )
      setSession((prior) => (prior === selection ? session : prior))
  }, [selection, session, boardReady])
  const directId = session?.run.triageChat ? undefined : session?.run.id
  const mode = session?.mode
  useEffect(() => {
    if (example || !enabled || !boardReady) return
    const saved = history.state?.factoryTask
    const factoryTask = directId && mode && mode !== 'closed' ? { id: directId, mode } : undefined
    if (saved?.id === factoryTask?.id && saved?.mode === factoryTask?.mode) return
    history.replaceState({ ...history.state, factoryTask }, '')
  }, [enabled, boardReady, directId, mode])
  function resume(run?: Run, mode: CornerMode = 'open', visitId?: string, section?: Section) {
    if (
      !run &&
      location.hash.startsWith('#/factory?') &&
      new URLSearchParams(location.hash.split('?')[1]).has('run')
    ) {
      location.hash = '/factory'
    }
    setSession(run && { run, mode, visitId, section })
  }
  const [answers, setAnswers] = useState<Record<string, AnswerDraft>>({})
  function openVisit(visit: Visit) {
    if (!enabled || new URLSearchParams(location.hash.split('?')[1]).has('run')) location.hash = '/factory'
    flow.open(visit.id)
    resume(visit.run, 'open', visit.id)
  }
  const answer = (key: string, draft: AnswerDraft) => setAnswers((prev) => ({ ...prev, [key]: draft }))
  async function revise(runId: string, revision: number, feedback: string) {
    const updated = await factory.request('/runs/' + runId + '/specification', {
      action: 'revise',
      revision,
      feedback,
    })
    if (!updated) return false
    const key = runId + ':' + revision
    setAnswers(({ [key]: _, ...rest }) => rest)
    return true
  }
  useEffect(() => {
    if (!enabled) {
      setSession(undefined)
    }
  }, [enabled])
  return (
    <FactoryContext.Provider
      value={
        enabled
          ? {
              ...factory,
              flow,
              now,
              items,
              newChat,
              session,
              resume,
              answers,
              answer,
              revise,
            }
          : null
      }
    >
      <TaskHistoryContext.Provider
        value={{ now, flow, ready: boardReady, error: factory.error, show: showHistory, open: openVisit }}
      >
        {children}
      </TaskHistoryContext.Provider>
    </FactoryContext.Provider>
  )
}
