import { useRef, type RefObject, type ReactNode } from 'react'
import { Terminal, ArrowUp, AtSign, CircleDashed, Paperclip, Plus, Scan, Square, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useControlMotion } from '../motion'
import { Button, Dropdown, Input, Tooltip } from '../primitives'
import type { AgentContext, AgentDraft } from './agent'
import { Attachments } from './AttachmentList'
import { MentionField, type MessageField } from './MentionField'
import './composer.css'

type Props = {
  field: RefObject<MessageField | null>
  options: readonly AgentContext[]
  draft: AgentDraft
  update: (change: Partial<AgentDraft>) => void
  send: () => void
  context?: AgentContext
  placeholder: string
  pending: boolean
  stop: () => void
  picker?: ReactNode
  toolsAvailable?: true | 'preview'
  fileCount: number
  ai: boolean
  addFiles: (files: FileList) => void
}
export function AgentComposer({
  field,
  draft,
  update,
  send,
  context,
  placeholder,
  options,
  pending,
  stop,
  ai,
  picker,
  toolsAvailable,
  fileCount,
  addFiles,
}: Props) {
  const { transition } = useControlMotion()
  const input = useRef<HTMLInputElement>(null)
  const preview = toolsAvailable === 'preview'
  const Icon = context?.icon ?? CircleDashed
  const mention = context?.mention ?? context?.id
  return (
    <div className="cp-compose">
      <div className="cp-attachments">
        {draft.context && context && (
          <div className="line cp-attachment" aria-live="polite" title={context.id + ' · ' + context.title}>
            <Icon />
            <span>{context.id}</span>
            <span className="clip">{context.title}</span>
            <Button variant="quiet" aria-label="Remove context" onClick={() => update({ context: false })}>
              <X />
            </Button>
          </div>
        )}
        <Attachments
          files={draft.files ?? []}
          remove={(id) => {
            update({ files: draft.files?.filter((f) => f.id !== id) })
            field.current?.focus()
          }}
        />
        <AnimatePresence initial={false}>
          {ai && (!!draft.files?.length || draft.tools) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={transition}
            >
              <div className="cp-file-note" role="status">
                {preview
                  ? 'Simulated tools · Files stay in this browser'
                  : draft.tools
                    ? 'Codex can run commands and edit chat copies' +
                      (fileCount ? ' · ' + fileCount + ' saved in chat' : '') +
                      (draft.files?.length ? ' · Sends text files up to 32 KB each' : '')
                    : toolsAvailable
                      ? 'Local preview · Enable Tools to send text copies'
                      : 'Local preview only · Agent can’t read these files'}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="cp-editor">
        <MentionField
          {...{ field, draft, update, send, options }}
          placeholder={draft.tools ? 'Ask Codex to create, edit or check files' : placeholder}
        />
        <div className="line cp-actions">
          {picker}
          {toolsAvailable && (
            <Tooltip
              variant="quiet"
              className="cp-tool-mode"
              aria-label="Tools"
              aria-pressed={!!draft.tools}
              disabled={pending}
              hint={
                preview
                  ? 'Preview simulated tool activity'
                  : 'Run commands and edit chat files in isolation. Changed text files are saved locally.'
              }
              onClick={() => {
                update({ tools: !draft.tools })
                field.current?.focus()
              }}
            >
              <Terminal /> Tools
            </Tooltip>
          )}
          <Tooltip
            variant="quiet"
            aria-label="Toggle page context"
            hint="Toggle page context"
            disabled={!context}
            aria-pressed={!!context && draft.context}
            onClick={() => update({ context: !draft.context })}
          >
            <Scan />
          </Tooltip>
          <Input
            hidden
            type="file"
            multiple
            ref={input}
            aria-label="Choose files"
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <Dropdown
            className="quiet"
            label="Add files and more"
            trigger={<Plus />}
            options={[
              { value: 'file', label: 'Attach files', icon: <Paperclip /> },
              ...(mention ? [{ value: 'mention', label: 'Mention ' + mention, icon: <AtSign /> }] : []),
            ]}
            onSelect={(action) => {
              if (action === 'file') input.current?.click()
              else if (context) field.current?.mention(context)
            }}
          />
          <Tooltip
            variant="quiet"
            aria-label={pending ? 'Stop response' : 'Send message'}
            hint={pending ? 'Stop response' : 'Send message'}
            disabled={!pending && !draft.text.trim() && !draft.files?.length}
            onClick={pending ? stop : send}
          >
            {pending ? <Square fill="currentColor" /> : <ArrowUp />}
          </Tooltip>
        </div>
      </div>
    </div>
  )
}
