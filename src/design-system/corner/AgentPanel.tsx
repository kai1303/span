import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  type Ref,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { History, MessageSquare, Plus, Trash2 } from 'lucide-react'
import { empty, useChatDraft } from './useChatDraft'
import { isImage } from './chatImages'
import { QuoteSelection } from './QuoteSelection'
import { MessageQueue } from './MessageQueue'
import { latestFiles } from './chatFiles'
import { attachments } from './attachments'
import {
  type ListSources,
  type SkillCatalog,
  promptLimit,
  composeMessage,
  type AgentContext,
  type AgentDraft,
  type AgentMessage,
  type LocalReply,
  type FollowUpReply,
  type ThreadEntry,
  type AskAgent,
} from './agent'
import { Button, Dropdown } from '../primitives'
import { AgentThread } from './AgentThread'
import { ToolPresentation, type PresentTool } from '../replies/ToolPresentation'
import { WorkReferences } from './WorkReference'
import { CornerPopover, type CornerMode } from './CornerPopover'
import { AgentIndicator } from './AgentIndicator'
import { ConfirmDialog } from '../ConfirmDialog'
import { chatLabel, conversationTitle, type ChatHistory } from './chatStatus'
import { ChatHeading } from './ChatHeading'
import { AgentSuggestions, AgentWelcome, type Welcome } from './AgentWelcome'
import type { MessageField } from './MentionField'
import { ComposerContext } from './composerPrompt'
import { AgentComposer } from './AgentComposer'
import { useAgentChats } from './useAgentChats'
import './agent.css'
import './session.css'

const newChatTitle = 'New chat'

export type HistoryActions = {
  chats: { id: string; label: string; unread: boolean }[]
  openChat: (id: string) => void
  newChatTitle: string
  removeChat?: () => void
  pending: boolean
}

type Props = {
  composerTeam?: (focus: () => void, hasDraft: (id: string) => boolean) => ReactNode
  renderHistory?: (actions: HistoryActions) => ReactNode
  replyTarget?: string
  returnToTarget?: (label: string) => (() => void) | undefined
  session?: {
    threadId?: string
    draftId?: string
    anchor?: string
    relatedIds?: ReadonlyMap<string, number>
    rememberThread?: boolean
    textOnly?: boolean
    sendMode?: string
    send?: (text: string) => Promise<boolean>
    title: string
    content: ReactNode
    leave: () => void
    change: (mode: CornerMode) => void
  }
  afterMessages?: (chatId: string, composing: boolean) => ReactNode
  presentTool?: PresentTool
  restoreSession?: (chatId: string, mode: CornerMode) => void
  chatAlias?: (id: string) => string
  sessionTitle?: (chatId: string) => string | undefined
  transcript?: (
    chatId: string,
    messages: AgentMessage[],
    composing: boolean,
  ) => { messages: AgentMessage[]; followUps: FollowUpReply[]; entries?: ThreadEntry[]; placeholder?: string }
  mentionSearch?: string
  archive?: ChatHistory
  newChatRef?: Ref<() => void>
  localRef?: Ref<(text: string) => void>
  draftRef?: Ref<(text: string, attached?: boolean) => boolean>
  onResetContext?: () => void
  mode: CornerMode
  dismissOnOutsideClick?: boolean
  onChange: (mode: CornerMode) => void
  context?: AgentContext
  fixedContext?: boolean
  hideMessageCaptions?: boolean
  skills?: SkillCatalog
  listSources?: ListSources
  mentions?: readonly AgentContext[]
  welcome: Welcome
  placeholder: string
  notice?: string
  agentLabel?: string
  agentUnavailable?: boolean | ((chatId: string) => boolean)
  picker?: (pending: boolean, chatId: string) => ReactNode
  replyActions?: (message: AgentMessage, chatId: string, repeat?: () => void) => ReactNode
  access?: (text: string, hasFiles: boolean) => 'workspace' | 'files'
  allowTools?: true | 'preview'
  captureAsk?: (draftId: string, chatId: string) => AskAgent
  ask?: AskAgent
  respond?: (text: string) => LocalReply | undefined
}
export function AgentPanel({
  renderHistory,
  replyTarget,
  returnToTarget,
  session,
  sessionTitle,
  restoreSession,
  chatAlias,
  composerTeam,
  afterMessages,
  presentTool,
  transcript,
  mentionSearch,
  archive,
  newChatRef,
  draftRef,
  onResetContext,
  localRef,
  mode,
  dismissOnOutsideClick,
  onChange,
  context,
  fixedContext,
  hideMessageCaptions,
  skills,
  listSources,
  mentions = [],
  welcome,
  placeholder,
  notice,
  respond,
  ask,
  captureAsk,
  access,
  allowTools,
  agentLabel,
  agentUnavailable: unavailable,
  picker,
  replyActions,
}: Props) {
  const [deleting, setDeleting] = useState<'confirm' | 'saving' | 'failed'>()
  const open = mode === 'open' || mode === 'full'
  const custom = !!session && !session.threadId
  const {
    threads,
    chat,
    related,
    current,
    loading,
    issue,
    rename,
    remove,
    status,
    select,
    submit,
    stop,
    queue,
  } = useAgentChats(open && !custom, ask, archive, captureAsk, session?.threadId, session?.relatedIds)
  const agentUnavailable = typeof unavailable === 'function' ? unavailable(current) : unavailable
  const draftId = session?.draftId ?? current
  const { draft, get, put, update, reset } = useChatDraft(draftId, archive)
  useEffect(() => {
    if (open && !session && current) restoreSession?.(current, mode)
  }, [open, session, current, mode, restoreSession])
  useEffect(() => {
    // Only resume bound conversations that actually exist in chat history.
    if (session?.threadId && !(session.rememberThread && chat)) return
    archive?.remember(current, draft.context, custom ? 'minimized' : mode)
  }, [
    archive,
    current,
    draft.context,
    !!draft.text,
    !!draft.quote,
    !!draft.sources?.length,
    !!draft.skill,
    mode,
    custom,
    !!chat,
    session?.rememberThread,
    session?.threadId,
  ])
  const latestDraft = useRef({ current, draft })
  latestDraft.current = { current, draft }
  const pending = !!chat?.messages.at(-1)?.pending
  const follow = useRef(true)
  const lastScrollTop = useRef(0)
  const inspecting = useRef<HTMLElement | null>(null)
  const field = useRef<MessageField>(null)
  const [headerTarget, setHeaderTarget] = useState<HTMLSpanElement | null>(null)
  const [actionTarget, setActionTarget] = useState<HTMLSpanElement | null>(null)
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const log = useRef<HTMLDivElement>(null)
  function addFiles(files: FileList) {
    const added = attachments(files)
    if (!added.length) return
    update({ files: [...(draft.files ?? []), ...added] })
    field.current?.focus()
  }
  function change(next: CornerMode) {
    if (session) {
      session.change(next)
      return
    }
    if (
      !open &&
      next === 'open' &&
      status &&
      !draft.skill &&
      !draft.sources?.length &&
      !draft.text &&
      !draft.quote &&
      !draft.files?.length
    ) {
      follow.current = true
      select(status.target)
      onResetContext?.()
    }
    if (next === 'closed') {
      stop()
      select('')
      onResetContext?.()
    }
    onChange(next)
  }
  useImperativeHandle(draftRef, () => (text: string, attached = false) => {
    session?.leave()
    const blank = get('')
    const available =
      !pending &&
      !draft.text &&
      !draft.quote &&
      !draft.files?.length &&
      !draft.sources?.length &&
      !draft.skill &&
      !blank.skill &&
      !blank.sources?.length &&
      !blank.text &&
      !blank.quote &&
      !blank.files?.length
    if (available) {
      select('')
      onResetContext?.()
      put({ text, context: attached }, '')
    }
    onChange('open')
    requestAnimationFrame(() => field.current?.focus())
    return available
  })
  // Board shortcuts open a local answer without sending the composer draft or attachments.
  useImperativeHandle(localRef, () => (text: string) => {
    const message = composeMessage({ text, context: true }, context, respond)
    if (message.reply === undefined) return
    session?.leave()
    follow.current = false
    inspecting.current = null
    submit(message, { fresh: true })
    onChange('open')
    requestAnimationFrame(() => log.current?.scrollTo({ top: 0 }))
  })
  const fileCount = allowTools ? latestFiles(chat?.messages ?? []).length : 0
  function repeat(message: AgentMessage) {
    // Never replace an unsent draft, cross page boundaries or replay file access.
    if (
      session ||
      pending ||
      loading ||
      agentUnavailable ||
      queue.items.length ||
      fileCount ||
      !draft.context ||
      !message.context?.href ||
      message.context.href !== context?.href ||
      draft.text ||
      draft.skill ||
      draft.files?.length ||
      draft.sources?.length ||
      draft.quote ||
      message.tools ||
      message.files?.length ||
      message.skill ||
      message.sources?.length ||
      message.quote
    )
      return
    return () => send({ text: message.text, parts: message.parts, context: true })
  }
  // A draft started during a live turn should never silently become an edit request.
  const modeLabel = session?.sendMode
  const writing = !!draft.text.trim() || !!draft.quote
  const differentTarget = writing && replyTarget && draft.replyTarget && draft.replyTarget !== replyTarget
  const goBack = differentTarget ? returnToTarget?.(draft.replyTarget!) : undefined
  const changedMode =
    differentTarget || (writing && modeLabel && draft.sendMode && draft.sendMode !== modeLabel)
  const updateDraft = (patch: Partial<AgentDraft>) =>
    update({
      ...patch,
      sendMode: (writing && draft.sendMode) || modeLabel,
      replyTarget: (writing && draft.replyTarget) || replyTarget,
    })
  function send(draft: AgentDraft) {
    if (changedMode) return
    if (draft.skill && draft.skill.agent !== skills?.agent) return
    if ([...draft.text.trim()].length > promptLimit) return
    if ((!draft.text.trim() && !draft.files?.length) || loading || agentUnavailable) return
    if (session?.send) {
      follow.current = true
      inspecting.current = null
      const text = draft.text.trim() + (draft.quote ? '\n\nQuoted context: ' + draft.quote : '')
      void session.send(text).then((accepted) => {
        if (accepted && (latestDraft.current.current !== current || latestDraft.current.draft === draft))
          reset()
      })
      return
    }
    const images = draft.files?.filter(isImage).length ?? 0
    if (images > 4 || (!allowTools && images)) return
    follow.current = true
    inspecting.current = null
    const hasFiles = !!draft.files?.some((file) => !isImage(file)) || fileCount > 0
    function prepare(value: AgentDraft) {
      const permission =
        access?.(value.text.trim(), hasFiles) ?? (allowTools && hasFiles ? 'files' : undefined)
      // Apply the panel's policy to restored drafts and queued edits without
      // changing the user's context preference on other pages.
      const input = fixedContext && !value.context ? { ...value, context: true } : value
      const result = composeMessage(input, context, respond, permission)
      return {
        ...result,
        sentAt: transcript ? Date.now() : undefined,
        agentLabel: result.reply === undefined ? agentLabel : undefined,
      }
    }
    const message = prepare(draft)
    if (message.localContent) follow.current = false
    const id = submit(message, {
      recompose: (text) => prepare({ ...draft, text, parts: undefined }),
    })
    if (!current) put({ ...empty, context: draft.context }, id)
    if (message.localContent)
      requestAnimationFrame(() =>
        log.current?.querySelector('.cp-log > :last-child')?.scrollIntoView({ block: 'start' }),
      )
    if (current) reset()
    else put(empty)
    if (current) field.current?.focus()
    else requestAnimationFrame(() => field.current?.focus())
  }
  useEffect(() => {
    const el = log.current
    if (!el?.firstElementChild || !current || loading) return
    // A new session follows its own latest item even if the previous log was scrolled up.
    if (session?.threadId) {
      follow.current = !session.anchor
      inspecting.current = null
    }
    if (session?.anchor) {
      const target = el.querySelector<HTMLElement>(
        '[data-thread-anchor="' + CSS.escape(session.anchor) + '"]',
      )
      el.scrollTop = target
        ? el.scrollTop + target.getBoundingClientRect().top - el.getBoundingClientRect().top - 12
        : 0
    }
    lastScrollTop.current = el.scrollTop
    const resize = new ResizeObserver(() => {
      const control = inspecting.current
      if (control && el.contains(control)) {
        // Reveal the expanded content above the composer, keeping the clicked row in view.
        const bounds = el.getBoundingClientRect()
        const room = control.getBoundingClientRect().top - bounds.top - 8
        const expanded = control.closest('.ar-tool, .ar-activity, details, [data-expandable-reply]')
        // A resize can fire a scroll event between quick taps and clear follow.
        // Keep the answer and review button with the activity when the whole reply fits.
        const reply = control.closest('.ar-reply')?.getBoundingClientRect()
        const target =
          reply && reply.height + 20 <= bounds.height ? reply : (expanded ?? control).getBoundingClientRect()
        const bottom = follow.current
          ? el.scrollHeight - el.scrollTop - el.clientHeight
          : target.bottom - bounds.bottom + 12
        const shift = Math.min(room, bottom)
        if (shift > 0.5) el.scrollTop += shift
      } else if (follow.current) {
        el.scrollTop = el.scrollHeight
        // An expanding panel clamps scrollTop before the scroll event fires.
        // If Markdown grows in between, that clamp isn't the reader scrolling up.
        lastScrollTop.current = el.scrollTop
      }
    })
    resize.observe(el)
    resize.observe(el.firstElementChild)
    return () => resize.disconnect()
  }, [current, mode, custom, loading, session?.threadId, session?.anchor])
  const toggle = useEffectEvent(() => change(open ? 'minimized' : 'open'))
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.shiftKey ||
        e.altKey ||
        !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') ||
        document.querySelector('dialog[open]:not([aria-modal="false"])')
      )
        return
      e.preventDefault()
      toggle()
    }
    document.addEventListener('keydown', shortcut, true)
    return () => {
      document.removeEventListener('keydown', shortcut, true)
    }
  }, [])
  function openChat(id: string) {
    session?.leave()
    follow.current = true
    select(id)
    onResetContext?.()
    onChange('open')
    requestAnimationFrame(() => field.current?.focus())
  }
  useImperativeHandle(newChatRef, () => () => openChat(''))
  const selected = chat ?? threads.find((row) => row.id === current)
  const title =
    session?.title ?? (current ? conversationTitle(selected, sessionTitle?.(current)) : newChatTitle)
  const chats = threads
    .filter((thread) => !chatAlias || chatAlias(thread.id) === thread.id)
    .map((thread) => ({
      id: thread.id,
      label: chatLabel(thread) + conversationTitle(thread, sessionTitle?.(thread.id)),
      unread: !!thread.unread,
    }))
  const removeChat = archive && chat && open && !session ? () => setDeleting('confirm') : undefined
  const history = renderHistory?.({ chats, openChat, newChatTitle, removeChat, pending }) ?? (
    <Dropdown
      label="Chat history"
      searchable
      placeholder="Search chats…"
      className="quiet"
      trigger={<History />}
      options={[
        { value: '', label: newChatTitle, icon: <Plus /> },
        ...chats.map(({ id, label, unread }, index) => ({
          value: id,
          label,
          unread,
          icon: <MessageSquare />,
          divider: index === 0,
        })),
        ...(removeChat
          ? [
              {
                value: 'remove',
                label: 'Remove current chat',
                icon: <Trash2 />,
                divider: true,
                disabled: pending,
              },
            ]
          : []),
      ]}
      onSelect={(id) => {
        if (id === 'remove') {
          removeChat?.()
          return
        }
        openChat(id)
      }}
    />
  )
  const hasDraft = !!queue.items.length || !!draft.text.trim() || !!draft.files?.length || !!draft.quote
  const composing = pending || hasDraft
  const saved = chat?.messages ?? []
  const messages = related.length
    ? [...saved, ...related].sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0))
    : saved
  const displayed = transcript?.(current, messages, composing)
  const hasThread = !!(chat || session?.threadId)
  return (
    <ToolPresentation.Provider value={presentTool}>
      {!custom && (
        <QuoteSelection
          choose={(quote) => {
            updateDraft({ quote })
            if (!open) (session?.change ?? onChange)('open')
            requestAnimationFrame(() => field.current?.focus())
          }}
        />
      )}
      <CornerPopover
        noun="chat"
        title={title}
        heading={
          session?.threadId ? (
            <>
              <span className="clip" style={{ flex: 1 }}>
                {title}
              </span>
              <span className="line" ref={setHeaderTarget} />
            </>
          ) : !session && chat ? (
            <ChatHeading
              key={chat.id}
              title={title}
              revision={chat.titleRevision}
              pending={!!chat.renaming}
              rename={rename}
            />
          ) : undefined
        }
        onFiles={custom || session?.textOnly ? undefined : addFiles}
        mode={mode}
        dismissOnOutsideClick={dismissOnOutsideClick}
        onChange={change}
        triggerStatus={status?.label}
        trigger={
          <>
            <AgentIndicator status={status} />
            Agent
          </>
        }
        trailing={history}
      >
        {custom ? (
          session.content
        ) : (
          <WorkReferences options={mentions}>
            <div
              className="cp-thread"
              data-conversation={hasThread && transcript ? 'continuous' : undefined}
              data-fit-height={session?.threadId ? 'session' : undefined}
              ref={log}
              onClickCapture={(event) => {
                const control = (event.target as Element).closest<HTMLElement>(
                  '.ar-reply :is(button[aria-expanded], summary), .ds-disclosure > button[aria-expanded]',
                )
                inspecting.current = control
              }}
              onWheel={(event) => {
                if (event.deltaY < 0) follow.current = false
                inspecting.current = null
              }}
              onPointerDown={() => {
                inspecting.current = null
              }}
              onKeyDown={() => {
                inspecting.current = null
              }}
              onScroll={({ currentTarget: el }) => {
                const gap = el.scrollHeight - el.scrollTop - el.clientHeight
                // A growing reply can open a gap before ResizeObserver runs. Only
                // upward movement pauses following. Reaching the end resumes it.
                if (gap <= 2) follow.current = true
                else if (el.scrollTop < lastScrollTop.current) follow.current = false
                lastScrollTop.current = el.scrollTop
              }}
            >
              {loading ? (
                <small role="status">Opening chat…</small>
              ) : hasThread ? (
                <ComposerContext.Provider
                  value={{
                    target,
                    headerTarget,
                    actionTarget,
                    focus: () => field.current?.focus(),
                    pending,
                    hasDraft,
                    suggest: (text) => {
                      if (!composing && !draft.text) field.current?.dictate(text)
                      else field.current?.focus()
                    },
                  }}
                >
                  <AgentThread
                    key={current}
                    intro={session?.content}
                    after={afterMessages?.(current, composing)}
                    followUps={displayed?.followUps}
                    entries={displayed?.entries}
                    hideMessageCaptions={hideMessageCaptions}
                    sessionHeader={session && { title: session.title, href: context?.href, agentLabel }}
                    messages={displayed?.messages ?? chat?.messages ?? []}
                    replyActions={
                      replyActions && ((message) => replyActions(message, current, repeat(message)))
                    }
                    notice={notice}
                    restore={(message) => {
                      updateDraft(message)
                      field.current?.focus()
                    }}
                  />
                </ComposerContext.Provider>
              ) : (
                <AgentWelcome {...welcome} />
              )}
              {issue && (
                <small role="status" className="cp-error">
                  {issue}
                </small>
              )}
            </div>
            {deleting && chat && (
              <ConfirmDialog
                title="Remove this chat from history?"
                action="Remove chat"
                pending={deleting === 'saving'}
                error={deleting === 'failed' ? 'Couldn’t remove this chat. Try again.' : undefined}
                onCancel={() => setDeleting(undefined)}
                onConfirm={() => {
                  setDeleting('saving')
                  void remove(chat.id)
                    .then(() => {
                      setDeleting(undefined)
                      put(empty, chat.id)
                      onResetContext?.()
                    })
                    .catch(() => setDeleting('failed'))
                }}
              >
                The conversation will no longer appear in this workspace’s chat history.
              </ConfirmDialog>
            )}
            <div ref={setTarget} className="cp-composer-prompt" />
            {changedMode && (
              <div className="line cp-mode-change">
                <small role="status">
                  {differentTarget ? 'Draft from ' + draft.replyTarget : 'You can now ' + modeLabel + '.'}
                </small>
                {goBack && (
                  <Button variant="quiet" onClick={goBack}>
                    Return to {draft.replyTarget}
                  </Button>
                )}
                <Button
                  variant="pill"
                  onClick={() => {
                    update({ sendMode: modeLabel, replyTarget })
                    field.current?.focus()
                  }}
                >
                  {differentTarget ? 'Use in ' + replyTarget : 'Keep draft'}
                </Button>
              </div>
            )}
            <AgentComposer
              draftId={draftId}
              team={composerTeam?.(
                () => field.current?.focus(),
                (id) => !!get(id).text.trim(),
              )}
              setActionTarget={setActionTarget}
              skills={skills}
              listSources={listSources}
              queue={<MessageQueue queue={queue} />}
              queued={queue.items.length > 0}
              loading={loading || agentUnavailable || !!changedMode}
              fixedContext={fixedContext}
              menuFirst={hasThread && fixedContext}
              mentionSearch={mentionSearch}
              options={context && !mentionSearch ? [context, ...mentions] : mentions}
              {...{
                context,
                draft,
                update: updateDraft,
                send: () => send(draft),
                field,
                placeholder: displayed?.placeholder ?? placeholder,
                pending,
                stop,
              }}
              picker={picker?.(pending, current)}
              ai={!!ask || !!captureAsk}
              toolsAvailable={allowTools}
              fileCount={fileCount}
              addFiles={session?.textOnly ? undefined : addFiles}
            />
            {!current &&
              draft.context &&
              context &&
              !draft.text &&
              !draft.quote &&
              !draft.skill &&
              !draft.sources?.length &&
              !draft.files?.length &&
              welcome.suggestions.length > 0 && (
                <AgentSuggestions
                  suggestions={welcome.suggestions}
                  choose={(text) => {
                    update({ text, parts: undefined })
                    field.current?.focus()
                  }}
                />
              )}
          </WorkReferences>
        )}
      </CornerPopover>
    </ToolPresentation.Provider>
  )
}
