import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { History, Plus } from 'lucide-react'
import { latestFiles } from './chatFiles'
import { attachments } from './attachments'
import { messageTitle, composeMessage, type AgentContext, type AgentDraft, type AskAgent } from './agent'
import { Dropdown } from '../primitives'
import { AgentThread } from './AgentThread'
import { CornerPopover, type CornerMode } from './CornerPopover'
import { AgentIndicator } from './AgentIndicator'
import { chatLabel } from './chatStatus'
import { AgentWelcome, type Welcome } from './AgentWelcome'
import type { MessageField } from './MentionField'
import { AgentComposer } from './AgentComposer'
import { useAgentChats } from './useAgentChats'
import './agent.css'

const empty: AgentDraft = { text: '', context: true }
type Props = {
  mode: CornerMode
  onChange: (mode: CornerMode) => void
  context?: AgentContext
  mentions?: readonly AgentContext[]
  welcome: Welcome
  placeholder: string
  notice: string
  agentLabel?: string
  picker?: (pending: boolean, resetTools: () => void) => ReactNode
  allowTools?: true | 'preview'
  ask?: AskAgent
  respond?: (text: string) => string | undefined
}
export function AgentPanel({
  mode,
  onChange,
  context,
  mentions = [],
  welcome,
  placeholder,
  notice,
  respond,
  ask,
  allowTools,
  agentLabel,
  picker,
}: Props) {
  const [draft, setDraft] = useState(empty)
  const open = mode === 'open' || mode === 'full'
  const { chats, chat, status, select, submit, stop } = useAgentChats(open, ask)
  const pending = !!chat?.messages.at(-1)?.pending
  const follow = useRef(true)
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
    if (!open && next === 'open' && status && !draft.text && !draft.files?.length && !draft.tools) {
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
  function send() {
    if ((!draft.text.trim() && !draft.files?.length) || pending) return
    follow.current = true
    const message = composeMessage({ ...draft, tools: allowTools ? draft.tools : false }, context, respond)
    void submit({ ...message, agentLabel: message.reply === undefined ? agentLabel : undefined })
    update({ text: '', parts: undefined, files: undefined })
    field.current?.focus()
  }
  useEffect(() => {
    const el = log.current
    if (!el?.firstElementChild || !chat?.id) return
    const resize = new ResizeObserver(() => {
      if (follow.current) el.scrollTop = el.scrollHeight
    })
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
        document.querySelector('dialog[open]')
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
        onScroll={({ currentTarget: el }) => {
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32
        }}
      >
        {chat ? (
          <AgentThread
            key={chat.id}
            messages={chat.messages}
            notice={notice}
            restore={(message) => {
              update(message)
              field.current?.focus()
            }}
          />
        ) : (
          <AgentWelcome
            {...welcome}
            suggestions={draft.context && context && !draft.text ? welcome.suggestions : []}
            choose={(text) => {
              update({ text, parts: undefined })
              field.current?.focus()
            }}
          />
        )}
      </div>
      <AgentComposer
        options={context ? [context, ...mentions] : mentions}
        {...{ context, draft, update, send, field, placeholder, pending, stop }}
        picker={picker?.(pending, () => update({ tools: false }))}
        ai={!!ask}
        toolsAvailable={allowTools}
        fileCount={latestFiles(chat?.messages ?? []).length}
        addFiles={addFiles}
      />
    </CornerPopover>
  )
}
