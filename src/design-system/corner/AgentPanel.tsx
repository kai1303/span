import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  type Ref,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { History, Plus } from 'lucide-react'
import { latestFiles } from './chatFiles'
import { attachments } from './attachments'
import {
  messageTitle,
  composeMessage,
  type AgentContext,
  type AgentDraft,
  type AgentMessage,
  type LocalReply,
  type AskAgent,
} from './agent'
import { Dropdown } from '../primitives'
import { AgentThread } from './AgentThread'
import { CornerPopover, type CornerMode } from './CornerPopover'
import { AgentIndicator } from './AgentIndicator'
import { chatLabel } from './chatStatus'
import { AgentSuggestions, AgentWelcome, type Welcome } from './AgentWelcome'
import type { MessageField } from './MentionField'
import { AgentComposer } from './AgentComposer'
import { useAgentChats } from './useAgentChats'
import './agent.css'

const empty: AgentDraft = { text: '', context: true }
type Props = {
  localRef?: Ref<(text: string) => void>
  draftRef?: Ref<(text: string, attached?: boolean) => boolean>
  mode: CornerMode
  onChange: (mode: CornerMode) => void
  context?: AgentContext
  mentions?: readonly AgentContext[]
  welcome: Welcome
  placeholder: string
  notice?: string
  agentLabel?: string
  picker?: (pending: boolean) => ReactNode
  replyActions?: (message: AgentMessage) => ReactNode
  access?: (text: string, hasFiles: boolean) => 'workspace' | 'files'
  allowTools?: true | 'preview'
  ask?: AskAgent
  respond?: (text: string) => LocalReply | undefined
}
export function AgentPanel({
  draftRef,
  localRef,
  mode,
  onChange,
  context,
  mentions = [],
  welcome,
  placeholder,
  notice,
  respond,
  ask,
  access,
  allowTools,
  agentLabel,
  picker,
  replyActions,
}: Props) {
  const [draft, setDraft] = useState(empty)
  const open = mode === 'open' || mode === 'full'
  const { chats, chat, status, select, submit, stop } = useAgentChats(open, ask)
  const pending = !!chat?.messages.at(-1)?.pending
  const follow = useRef(true)
  const inspecting = useRef<HTMLElement | null>(null)
  const field = useRef<MessageField>(null)
  const log = useRef<HTMLDivElement>(null)
  function update(patch: Partial<AgentDraft>) {
    setDraft((d) => ({ ...d, ...patch }))
  }
  function addFiles(files: FileList) {
    const added = attachments(files)
    if (!added.length) return
    setDraft((d) => ({ ...d, files: [...(d.files ?? []), ...added] }))
    field.current?.focus()
  }
  function change(next: CornerMode) {
    if (!open && next === 'open' && status && !draft.text && !draft.files?.length) {
      follow.current = true
      select(status.target)
    }
    if (next === 'closed') {
      stop()
      select('')
      setDraft(empty)
    }
    onChange(next)
  }
  useImperativeHandle(draftRef, () => (text: string, attached = false) => {
    const available = !pending && !draft.text && !draft.files?.length
    if (available) {
      select('')
      setDraft({ text, context: attached })
    }
    onChange('open')
    requestAnimationFrame(() => field.current?.focus())
    return available
  })
  // Board shortcuts open a local answer without sending the composer draft or attachments.
  useImperativeHandle(localRef, () => (text: string) => {
    const message = composeMessage({ text, context: true }, context, respond)
    if (message.reply === undefined) return
    follow.current = false
    inspecting.current = null
    void submit(message, true)
    onChange('open')
    requestAnimationFrame(() => log.current?.scrollTo({ top: 0 }))
  })
  const fileCount = allowTools ? latestFiles(chat?.messages ?? []).length : 0
  function send() {
    if ((!draft.text.trim() && !draft.files?.length) || pending) return
    follow.current = true
    inspecting.current = null
    const hasFiles = !!draft.files?.length || fileCount > 0
    const permission = access?.(draft.text.trim(), hasFiles) ?? (allowTools && hasFiles ? 'files' : undefined)
    const message = composeMessage(draft, context, respond, permission)
    if (message.localContent) follow.current = false
    void submit({ ...message, agentLabel: message.reply === undefined ? agentLabel : undefined })
    if (message.localContent)
      requestAnimationFrame(() =>
        log.current?.querySelector('.cp-log > :last-child')?.scrollIntoView({ block: 'start' }),
      )
    update({ text: '', parts: undefined, files: undefined })
    field.current?.focus()
  }
  useEffect(() => {
    const el = log.current
    if (!el?.firstElementChild || !chat?.id) return
    const resize = new ResizeObserver(() => {
      const control = inspecting.current
      if (control && el.contains(control)) {
        // Reveal the expanded content above the composer, keeping the clicked row in view.
        const bounds = el.getBoundingClientRect()
        const room = control.getBoundingClientRect().top - bounds.top - 8
        const expanded = control.closest('.ar-tool, .ar-activity, details')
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
      } else if (follow.current) el.scrollTop = el.scrollHeight
    })
    resize.observe(el)
    resize.observe(el.firstElementChild)
    return () => resize.disconnect()
  }, [chat?.id, mode])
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
  const history = (
    <Dropdown
      label="Chat history"
      className="quiet"
      trigger={<History />}
      options={[
        { value: '', label: 'New chat', icon: <Plus /> },
        ...chats.map((c) => ({ value: c.id, label: chatLabel(c) + messageTitle(c.messages[0]) })),
      ]}
      onSelect={(id) => {
        follow.current = true
        select(id)
        setDraft(empty)
        onChange('open')
        requestAnimationFrame(() => field.current?.focus())
      }}
    />
  )
  return (
    <CornerPopover
      noun="chat"
      title={chat ? messageTitle(chat.messages[0]) : 'New chat'}
      onFiles={addFiles}
      mode={mode}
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
      <div
        className="cp-thread"
        ref={log}
        onClickCapture={(event) => {
          const control = (event.target as Element).closest<HTMLElement>(
            '.ar-reply :is(button[aria-expanded], summary)',
          )
          inspecting.current = control
        }}
        onWheel={() => {
          inspecting.current = null
        }}
        onPointerDown={() => {
          inspecting.current = null
        }}
        onKeyDown={() => {
          inspecting.current = null
        }}
        onScroll={({ currentTarget: el }) => {
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32
        }}
      >
        {chat ? (
          <AgentThread
            key={chat.id}
            messages={chat.messages}
            replyActions={replyActions}
            notice={notice}
            restore={(message) => {
              update(message)
              field.current?.focus()
            }}
          />
        ) : (
          <AgentWelcome {...welcome} />
        )}
      </div>
      <AgentComposer
        options={context ? [context, ...mentions] : mentions}
        {...{ context, draft, update, send, field, placeholder, pending, stop }}
        picker={picker?.(pending)}
        ai={!!ask}
        toolsAvailable={allowTools}
        fileCount={fileCount}
        addFiles={addFiles}
      />
      {!chat && draft.context && context && !draft.text && welcome.suggestions.length > 0 && (
        <AgentSuggestions
          suggestions={welcome.suggestions}
          choose={(text) => {
            update({ text, parts: undefined })
            field.current?.focus()
          }}
        />
      )}
    </CornerPopover>
  )
}
