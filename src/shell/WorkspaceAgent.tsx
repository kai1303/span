import { TaskProfile } from '../domains/factory/ProfileSettingsPanel'
import { modelName, selectionLabel, stageModel } from '../domains/factory/stageModels'
import type { FactoryProfile } from '../domains/factory/factoryProfiles'
import { AgentTeamComposer } from '../design-system/corner/AgentTeamComposer'
import { factoryActivity } from '../domains/factory/team'
import { taskReplies } from '../domains/factory/TaskReplies'
import { reviewChat } from '../domains/factory/reviewChat'
import { testingChat } from '../domains/factory/testingChat'
import { codingChat, stageAccess } from '../domains/factory/codingChat'
import { ConversationHistory } from '../domains/factory/SessionList'
import { useFactoryScope } from '../domains/factory/FactoryScope'
import {
  sessionTrace,
  visitChatId,
  visitTurns,
  type AgentRole,
  type Run,
  type Visit,
} from '../domains/factory/model'
import { AgentSession, taskEntries, triageReplies } from '../domains/factory/AgentSession'
import { replyTarget, taskVisit } from '../domains/factory/taskConversation'
import { intakeMessage, triageTranscript } from '../domains/factory/triageTranscript'
import { intakePresentation } from '../domains/factory/IntakeToolDetails'
import { FactoryTool } from '../domains/factory/FactoryTool'
import { factoryMentions } from './factoryMentions'
import { knowledgeIndex } from '../domains/workspace/knowledgeIndex'
import { useDevelopment } from '../domains/workspace/developmentSource'
import { Investigation } from '../domains/operations/Investigation'
import { atReadingPosition } from './readingPosition'
import { useCurrentView } from '../readingView'
import { agentNames, defaultAgent, type AgentId } from '../domains/workspace/agents'
import { personalIntegrations } from '../domains/workspace/identity'
import { AgentPicker, useInstallations } from '../domains/workspace/AgentPicker'
import { endpoint, example } from '../domains/workspace/repository'
import { readerRequest } from '../domains/workspace/blogs/useLibrary'
import { listSources } from './agentSources'
import { asksInvestigation } from './agentIssue'
import {
  implementationModel,
  implementationPhase,
  intakeDefaults,
  preferenceScope,
} from '../domains/factory/effort'
import { discussionStream } from '../domains/factory/discussion'
import { useChatModel } from './useChatModel'
import { agentSkills } from './agentSkills'
import { chatHistory } from './chatHistory'
import { askFactoryAgent, askAgent, chatAccess, loadKnowledge } from './agentClient'
import { replyTask, type TaskPreset } from './agentTask'
import { replyUpdate, type TaskUpdate } from './agentTaskUpdate'
import { TaskUpdateReview } from './TaskUpdateReview'
import { LoadingIndicator, Anchor, Button, Select } from '../design-system/primitives'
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
import { CirclePlus, Pencil, RefreshCw } from 'lucide-react'
import { AgentPanel, EffortMeter, type CornerMode } from '../design-system/corner'
import { allowTraversal } from './agentGraph'
import { traceLinks } from './traceLinks'
import { readingSource, agentContext, recentRows, type AgentSource } from './agentContext'

const agentThread = (visit: Visit) => (example ? 'example-' + visit.id : visitChatId(visit))
// Intake shares its transcript with the team but keeps a separate unsent message.
const agentDraft = (visit: Visit) => agentThread(visit) + (visit.index ? '' : '.intake')

export function WorkspaceAgent({
  drawer,
  draftRef,
  onResetContext,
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
  onResetContext: () => void
  draftTask: (preset: TaskPreset) => void
  updateTask: (review: TaskUpdate) => Promise<void>
  revision?: number
}) {
  const projectKnowledge = useMemo(knowledgeIndex, [route.role])
  const source = readingSource(
    { ...route, projectKnowledge, development: useDevelopment() },
    useCurrentView(),
    preview,
  )
  const [review, showReview] = useState<TaskUpdate>()
  const [archive] = useState(() => chatHistory(endpoint))
  const [mode, setMode] = useState<CornerMode>(archive.initial.mode)
  const [taskProfiles, setTaskProfiles] = useState<Record<string, FactoryProfile | undefined>>({})
  const [chosen, choose] = useState<AgentId>()
  const scope = useFactoryScope()
  const factory = source.page.key === 'factory' && !source.item && !source.id && !source.graphNode
  const session = factory ? scope?.session?.run : undefined
  const panelMode = drawer ? 'minimized' : session && scope?.session ? scope.session.mode : mode
  const visitId = scope?.session?.visitId
  const visits = session ? sessionTrace([session]).visits : []
  const selected = visits.find((v) => v.id === visitId)
  // A row opens a single visit. Graph, history and direct links still open a combined task.
  const [individual, switchTo] = useState<{ id: string; origin?: NonNullable<typeof scope>['session'] }>()
  const direct = individual && selected?.id === individual.id ? selected : undefined
  useEffect(() => {
    if (individual && !direct) switchTo(undefined)
  }, [individual, direct?.id])
  const team = useMemo(() => {
    if (!factory || !scope || panelMode === 'closed' || panelMode === 'minimized') return []
    return factoryActivity(scope.flow.visits)
  }, [factory, scope?.flow.visits, panelMode])
  const visit = direct ?? (example ? (selected ?? visits.find((v) => v.current)) : taskVisit(visits, visitId))
  // Review changes the controls below the transcript, never the conversation.
  const thread = example ? undefined : session
  const intake = !!thread && visit?.index === 0
  const access = thread && visit ? stageAccess(visit) : undefined
  const { turn, connecting, legacy, editable } = access ?? {}
  const coding = thread && visit?.index === 1 ? codingChat(visit, access) : undefined
  const testing = thread && visit?.index === 2 ? testingChat(visit, access) : undefined
  const reviewing = thread && visit?.index === 3 ? reviewChat(visit, access) : undefined
  const stageChat = coding ?? testing ?? reviewing
  const blocked = editable && thread && !turn?.canSteer ? scope?.blocked(thread.task) : undefined
  const threadTitle =
    (example || direct) && visit ? visit.stage.name + ' · ' + visit.run.title : session?.title
  const { checking, connected, error, refresh } = useInstallations(
    panelMode === 'open' || panelMode === 'full',
    factory && !example,
  )
  const preferred = defaultAgent()
  const agent = thread
    ? connected.find((id) => id === 'codex')
    : ([chosen, preferred].find((id) => id && connected.includes(id)) ??
      (checking ? undefined : connected.at(0)))
  const name = agent && agentNames[agent]
  const role = visit?.stage.name.toLowerCase() as AgentRole | undefined
  const shared = !!thread?.sharedImplementation && implementationPhase(role)
  const pinned = role && thread?.profiles?.[role]
  const profile =
    factory && agent === 'codex'
      ? thread && role
        ? shared
          ? {
              model: pinned?.model || implementationModel.model,
              effort: pinned?.effort ?? thread.factoryProfile?.effort ?? implementationModel.effort,
              locked: modelName(pinned?.model || implementationModel.model),
            }
          : thread.profiles?.[role]?.provider === 'claude'
            ? undefined
            : thread.profiles?.[role]
        : intakeDefaults(scope?.board?.profiles?.intake)
      : undefined
  const model = useChatModel(
    agent,
    factory ? endpoint + '.factory.' + preferenceScope(visit) : endpoint,
    profile,
    factory && !example && agent === 'codex',
  )
  const activeTurn = !!thread && !intake && (!!turn?.canSteer || connecting)
  const stageSelection = {
    model: model.id || (profile?.model ? '' : undefined),
    effort: model.effort.value || (profile?.effort ? '' : undefined),
  }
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
    if (panelMode === 'closed' || panelMode === 'minimized') return []
    return factory ? factoryMentions(source, scope?.board) : recordMentions(source)
  }, [
    panelMode,
    factory,
    scope?.board,
    source.items,
    source.item?.id,
    source.page,
    source.role,
    source.view,
    source.today,
  ])
  const aliases = useMemo(() => {
    const ids = new Map<string, string>()
    if (factory && !example)
      for (const { run, order } of sessionTrace(scope?.board?.runs ?? []).visits) {
        if (order) ids.set(visitChatId({ run, order }), visitChatId({ run, order: 0 }))
      }
    return ids
  }, [factory, scope?.board?.runs])
  const intakeForChat = (id: string) =>
    scope?.board?.runs.find(
      (run) => run.stage !== 'discarded' && visitChatId({ run, order: 0 }) === (aliases.get(id) ?? id),
    )
  const triageRun = factory && !example ? (thread ? () => thread : intakeForChat) : undefined
  function intakePreset(id: string) {
    if (!factory || example || agent !== 'codex' || triageRun?.(id) || !scope?.board) return
    return taskProfiles[id] ?? scope.board.factoryProfiles?.workspace ?? 'custom'
  }
  const sessionContent = (run: Run, composing: boolean) => {
    const current = thread ? visit : sessionTrace([run]).visits[0]
    return (
      <AgentSession
        key={run.id}
        run={run}
        coding={coding}
        testing={testing}
        reviewing={reviewing}
        visit={current}
        back={() => scope?.resume()}
        discussion={current?.index === 0}
        composing={current?.index === 0 && composing}
      />
    )
  }
  // Keep the patch with the report it belongs to, before its copy action and any follow-up questions.
  const section = scope?.session?.section
  const reviewFooter =
    thread &&
    reviewing?.report?.output &&
    !reviewing.earlier &&
    thread.patch &&
    (section === 'Changes' || section === 'Patch summary')
      ? { turn: reviewing.report, content: sessionContent(thread, false) }
      : undefined
  const list = source.item ? 'Related items' : 'Recent items'
  return (
    <>
      <AgentPanel
        composerTeam={
          scope && (team.length || direct)
            ? (focus, hasDraft) => (
                <AgentTeamComposer
                  defaultExpanded={panelMode === 'full'}
                  selected={direct?.id}
                  paused={scope.flow.paused}
                  agents={team.map(({ visit: target, prompt, ...agent }) => ({
                    ...agent,
                    draft: hasDraft(agentDraft(target)),
                    detail: prompt && <span>{prompt}</span>,
                  }))}
                  open={(id) => {
                    if (id === direct?.id) return focus()
                    const target = team.find((a) => a.id === id)?.visit
                    if (!target) return
                    switchTo({ id, origin: direct ? individual?.origin : scope.session })
                    scope.flow.open(id)
                    scope.resume(target.run, panelMode, id)
                    requestAnimationFrame(focus)
                  }}
                  back={() => {
                    const origin = individual?.origin
                    switchTo(undefined)
                    scope.resume(origin?.run, panelMode, origin?.visitId, origin?.section)
                    setMode(panelMode)
                    requestAnimationFrame(focus)
                  }}
                />
              )
            : undefined
        }
        presentTool={intakePresentation}
        archive={archive}
        renderHistory={(actions) => <ConversationHistory {...actions} resetContext={onResetContext} />}
        newChatRef={factory ? scope?.newChat : undefined}
        replyTarget={triageRun ? (visit ? replyTarget(visit) : 'Intake') : undefined}
        returnToTarget={
          thread && scope
            ? (label) => {
                const prior = visits.find((v) => replyTarget(v) === label)
                if (prior && taskVisit(visits, prior.id) === prior)
                  return () => scope.resume(thread, panelMode, prior.id)
              }
            : undefined
        }
        fixedContext={!!direct || !!triageRun || !!stageChat}
        dismissOnOutsideClick={factory}
        hideMessageCaptions={factory}
        notice={
          legacy
            ? 'This visit has no saved Codex thread. You can still read the transcript.'
            : thread
              ? scope?.error || (!connecting && blocked) || undefined
              : undefined
        }
        mentionSearch={
          stageChat ? 'Mention ticket or repo' : factory ? 'Mention a ticket or repository' : undefined
        }
        session={
          scope && session
            ? {
                threadId: direct ? agentThread(direct) : thread && visitChatId({ run: thread, order: 0 }),
                draftId: direct && agentDraft(direct),
                relatedIds:
                  !direct && thread
                    ? new Map(
                        visits.slice(1).map((v) => {
                          const last = visitTurns(v).at(-1)
                          return [
                            visitChatId(v),
                            last ? last.started + (last.elapsedMs ?? 0) + 1 : thread.created + v.order,
                          ]
                        }),
                      )
                    : undefined,
                anchor:
                  thread &&
                  selected &&
                  !selected.current &&
                  !scope.session?.section &&
                  !(coding?.mode === 'edit' && thread.stage === 'failed')
                    ? selected.id
                    : undefined,
                rememberThread: !!thread && !direct,
                textOnly: !!thread || !!direct,
                sendMode:
                  stageChat?.sendMode ??
                  (legacy ? 'read this stage' : undefined) ??
                  (intake
                    ? 'discuss the design'
                    : role === 'delivery'
                      ? turn?.canSteer
                        ? 'guide delivery'
                        : 'ask about delivery'
                      : undefined),
                send:
                  !intake && turn?.canSteer
                    ? async (question) => {
                        const updated = await scope.request('/runs/' + session.id + '/steering', {
                          role: turn.role,
                          attempt: turn.attempt,
                          started: turn.started,
                          question,
                        })
                        return !!updated
                      }
                    : editable && visit
                      ? async (question) => {
                          const updated = await scope.request('/runs/' + session.id + '/continuation', {
                            role: visit.index === 2 ? 'testing' : 'coding',
                            attempt: visit.attempt,
                            question,
                            ...stageSelection,
                          })
                          return !!updated
                        }
                      : undefined,
                title: threadTitle ?? session.title,
                content: thread ? null : (
                  <AgentSession
                    embedded={!!direct}
                    run={session}
                    visit={visit}
                    back={() => {
                      scope.resume()
                      setMode('open')
                    }}
                  />
                ),
                leave: () => scope.resume(),
                change: (next) => {
                  if (next === 'closed') scope.resume()
                  else scope.resume(session, next, visitId, scope.session?.section)
                  if (next === 'minimized' || next === 'closed') setMode(next)
                },
              }
            : undefined
        }
        chatAlias={(id) => aliases.get(id) ?? id}
        restoreSession={
          factory && !example
            ? (id, next) => {
                // Explicit Factory links own the initial selection and detail section.
                if (new URLSearchParams(location.hash.split('?')[1]).has('run')) return
                const run = intakeForChat(id)
                if (run && (aliases.has(id) || !sessionTrace([run]).visits[0]?.current))
                  scope?.resume(run, next)
              }
            : undefined
        }
        sessionTitle={(id) => {
          const run = intakeForChat(id)
          return run?.title
        }}
        transcript={
          triageRun &&
          ((id, messages, composing) => {
            if (direct?.index)
              return { messages, followUps: [], entries: taskReplies([direct], reviewFooter) }
            const run = triageRun(id)
            const transcript = triageTranscript(
              messages.map(intakeMessage),
              triageReplies(run, panelMode, composing),
              run,
              run && scope?.board?.origins?.[run.path],
            )
            return {
              ...transcript,
              placeholder: run?.stage === 'specReview' ? 'Ask for changes or keep discussing…' : undefined,
              entries: thread
                ? taskEntries(
                    visits,
                    panelMode,
                    !!run?.triageChat && messages.some((m) => m.spanMcp),
                    intake,
                    reviewFooter,
                  )
                : [],
            }
          })
        }
        afterMessages={
          triageRun && !reviewFooter
            ? (id, composing) => {
                const run = triageRun(id)
                if (!run) return null
                return sessionContent(run, composing)
              }
            : undefined
        }
        draftRef={draftRef}
        onResetContext={onResetContext}
        localRef={localRef}
        replyActions={(message, _chatId, repeat) => {
          if (message.context?.href?.startsWith('#/tasks/') && asksInvestigation(message.text)) {
            if (message.pending) {
              const tools = message.response?.tools ?? []
              const count = tools.filter(
                (tool) => tool.status === 'completed' && tool.result !== 'Lookup budget reached',
              ).length
              const progress =
                message.activity === 'responding' || count >= 5
                  ? 'Preparing report'
                  : tools.length
                    ? 'Checking sources'
                    : 'Collecting evidence'
              return (
                <small role="status">
                  {progress}
                  {message.spanMcp && ' · ' + count + ' of 5 lookups'}
                </small>
              )
            }
            if (!message.error && message.reply)
              return repeat ? (
                <Button variant="quiet" onClick={repeat}>
                  <RefreshCw /> Reinvestigate
                </Button>
              ) : message.context.href !== context?.href ? (
                <Anchor href={message.context.href}>Open issue to reinvestigate</Anchor>
              ) : null
          }
          if (
            message.spanMcp &&
            !message.error &&
            (message.response?.factoryReview || message.response?.factorySession)
          )
            return <FactoryTool response={message.response} pending={!!message.pending} />
          if (message.pending) return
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
        access={
          agent === 'codex'
            ? (text, files) => (factory && !files ? 'workspace' : chatAccess(text, files))
            : undefined
        }
        allowTools={!thread && agent === 'codex' ? true : undefined}
        agentLabel={!factory && !thread && model.selected ? name + ' · ' + model.selected.label : name}
        agentUnavailable={(id) => {
          const preset = intakePreset(id)
          return (
            !!(example && direct) ||
            thread?.stage === 'preparing' ||
            !agent ||
            (!activeTurn && (!preset || preset === 'custom') && model.unavailable) ||
            legacy ||
            connecting ||
            !!(thread && scope?.busy) ||
            !!blocked
          )
        }}
        skills={!thread && !example && agent ? agentSkills(endpoint, agent, agentNames[agent]) : undefined}
        picker={(pending, chatId) => {
          const preset = intakePreset(chatId)
          const fresh = preset && scope?.board
          return agent ? (
            <div className="wa-chat-pickers">
              {!thread && (
                <AgentPicker
                  value={agent}
                  available={connected}
                  label="Span chat agent"
                  disabled={pending}
                  choose={choose}
                />
              )}
              {fresh && (
                <TaskProfile
                  compact
                  disabled={pending}
                  value={taskProfiles[chatId]}
                  settings={fresh.factoryProfiles}
                  saved={fresh.profiles}
                  choose={(value) => setTaskProfiles((prev) => ({ ...prev, [chatId]: value }))}
                />
              )}
              {preset && preset !== 'custom' ? (
                <small className="clip">
                  {selectionLabel(stageModel(scope?.board?.factoryProfiles, preset, 'intake'))}
                </small>
              ) : (
                <>
                  <Select
                    key={agent}
                    className="wa-model"
                    label={name + ' model'}
                    title={model.hint ?? model.selected?.label ?? 'Choose model'}
                    placeholder="Search models…"
                    disabled={pending || activeTurn || legacy || model.loading || shared}
                    value={model.id}
                    triggerIcon={model.loading ? <LoadingIndicator label="Loading models" /> : undefined}
                    triggerLabel={model.loading ? '' : model.label}
                    options={model.options}
                    onChange={model.choose}
                  />
                  {agent === 'codex' && model.effort.levels.length > 0 && (
                    <EffortMeter
                      key={model.id + '-effort'}
                      label={model.effort.label}
                      defaultValue={model.effort.defaultValue}
                      disabled={pending || activeTurn || legacy || shared}
                      value={model.effort.value}
                      options={model.effort.options}
                      onChange={model.effort.choose}
                    />
                  )}
                </>
              )}
            </div>
          ) : error ? (
            <Button variant="quiet" className="wa-picker" onClick={refresh}>
              Retry agents
            </Button>
          ) : factory && (checking || connecting || thread?.stage === 'preparing') ? (
            <span className="wa-picker" aria-hidden />
          ) : !checking && factory ? (
            <Button variant="quiet" className="wa-picker" onClick={refresh}>
              Retry Codex
            </Button>
          ) : !checking ? (
            <Anchor className="wa-picker" href={personalIntegrations} onClick={() => setMode('closed')}>
              Connect agent
            </Anchor>
          ) : (
            <span className="wa-picker" role="status">
              Checking agents…
            </span>
          )
        }}
        mode={panelMode}
        onChange={(next) => {
          if (next === 'closed') choose(undefined)
          else if (mode === 'closed') choose(agent)
          setMode(next)
        }}
        context={
          thread && context
            ? {
                ...context,
                title: intake ? context.title : (threadTitle ?? thread.title),
                href: '#/factory?run=' + thread.id,
              }
            : context
        }
        mentions={mentions}
        listSources={thread ? undefined : (signal) => listSources(source, readerRequest, signal)}
        welcome={{
          heading: 'Span Agent',
          description: factory
            ? undefined
            : hiringStatus
              ? 'Use “Hiring status for” followed by a candidate name or position title for a local lookup.'
              : !agent || agent === 'codex'
                ? undefined
                : name + ' receives your question and attached context.',
          suggestions: mode === 'open' || mode === 'full' ? agentSuggestions(source) : [],
        }}
        placeholder={
          example && direct
            ? 'Read-only example'
            : thread?.stage === 'preparing'
              ? 'Preparing the workspace…'
              : (stageChat?.placeholder ??
                (!agent
                  ? 'Write a message…'
                  : thread
                    ? legacy
                      ? 'Read-only transcript'
                      : role === 'delivery'
                        ? turn?.canSteer || connecting
                          ? 'Guide delivery…'
                          : 'Ask about delivery…'
                        : 'Message ' + (visit?.stage.name ?? 'Codex') + '…'
                    : factory
                      ? 'Ask or @mention a ticket or repo'
                      : 'Ask ' + name + ' or @mention a record'))
        }
        captureAsk={(draftId, chatId) => {
          const preset = intakePreset(draftId)
          const requested = preset ? taskProfiles[draftId] : undefined
          const overrides =
            preset && preset !== 'custom' ? { model: undefined, effort: undefined } : model.overrides
          // A new draft gets its durable chat ID only on first send.
          if (requested && chatId !== draftId) {
            setTaskProfiles((previous) => {
              const next = { ...previous, [chatId]: requested }
              delete next[draftId]
              return next
            })
          }
          const position = atReadingPosition(source)
          return (query) => {
            if (thread && !intake) {
              if (!visit) throw new Error('Open an existing Factory session.')
              const stream = askFactoryAgent(
                endpoint,
                thread.id,
                visit.stage.name.toLowerCase(),
                visit.attempt,
                // Existing visits stay bound to their checkout. Send the visible
                // @ references as text, without attaching other workspace records.
                { ...query, mentions: undefined },
                stageSelection.model,
                stageSelection.effort,
              )
              return scope ? discussionStream(stream, scope.refreshDiscussion) : stream
            }
            const triage =
              factory && !example && agent === 'codex' && query.spanMcp && query.attached && query.chatId
                ? { chat: query.chatId, run: triageRun?.(query.chatId)?.id, factoryProfile: requested }
                : undefined
            const stream = askAgent(
              endpoint,
              query.attached ? position : source,
              query,
              agent,
              readerRequest,
              triage ? overrides.model : model.selected?.id,
              triage,
              triage ? overrides.effort : model.effort.value || undefined,
            )
            return triage && scope ? discussionStream(stream, scope.refreshDiscussion) : stream
          }
        }}
        respond={(text) => {
          // Factory messages always belong to the agent, even before a run exists.
          if (factory || thread) return
          if (
            (source.item?.service || source.item?.incident) &&
            /^(?:investigate (?:infrastructure|this (?:service|incident))|(?:show )?(?:the )?blast radius|(?:suggest )?recovery actions)[.?!]?$/i.test(
              text,
            )
          ) {
            return {
              summary: 'Infrastructure investigation · Read-only',
              content: (
                <Investigation
                  items={source.items}
                  focus={source.item}
                  now={source.observationTime ?? Date.now()}
                />
              ),
            }
          }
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
