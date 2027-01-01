import { TwoToneIcon } from '../TwoToneIcon'
import { useState, useRef, type RefObject, type ReactNode } from 'react'
import {
  Maximize2,
  Minimize2,
  Mic,
  MicOff,
  Layers,
  BookOpen,
  CodeXml,
  ArrowUp,
  ArrowUpRight,
  AtSign,
  CircleDashed,
  Paperclip,
  Plus,
  Scan,
  Square,
  X,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useControlMotion } from '../motion'
import { Modal, Button, Dropdown, Input, Tooltip, TooltipLink, type MenuOption } from '../primitives'
import { useDictation } from './useDictation'
import { SkillPicker } from './SkillPicker'
import { SourcePicker } from './SourcePicker'
import { promptLimit, type SkillCatalog, type ListSources, type AgentContext, type AgentDraft } from './agent'
import { isImage } from './chatImages'
import { Attachments } from './AttachmentList'
import { MentionField, type MessageField } from './MentionField'
import './composer.css'

type Props = {
  skills?: SkillCatalog
  listSources?: ListSources
  setActionTarget?: (target: HTMLSpanElement | null) => void
  action?: string
  queue?: ReactNode
  queued?: boolean
  field: RefObject<MessageField | null>
  options: readonly AgentContext[]
  fixedContext?: boolean
  menuFirst?: boolean
  mentionSearch?: string
  draft: AgentDraft
  update: (change: Partial<AgentDraft>) => void
  send: () => void
  context?: AgentContext
  placeholder: string
  loading?: boolean
  pending: boolean
  stop: () => void
  picker?: ReactNode
  toolsAvailable?: true | 'preview'
  fileCount: number
  ai: boolean
  addFiles?: (files: FileList) => void
}
// Keep the team and its animation mounted when the editor switches to another draft.
export function AgentComposer({ team, draftId, ...props }: Props & { team?: ReactNode; draftId: string }) {
  const [expanded, expand] = useState(false)
  return (
    <div className="cp-compose" data-expanded={expanded || undefined}>
      {team && <div className="cp-team">{team}</div>}
      <ComposerFields key={draftId} {...props} expanded={expanded} expand={expand} />
    </div>
  )
}

function ComposerFields({
  expanded,
  expand,
  action,
  setActionTarget,
  skills,
  listSources,
  queue,
  queued,
  field,
  draft,
  update,
  send,
  context,
  placeholder,
  options,
  fixedContext,
  menuFirst,
  mentionSearch,
  loading,
  pending,
  stop,
  ai,
  picker,
  toolsAvailable,
  fileCount,
  addFiles,
}: Props & { expanded: boolean; expand: (value: boolean) => void }) {
  const { transition } = useControlMotion()
  const input = useRef<HTMLInputElement>(null)
  const preview = toolsAvailable === 'preview'
  const images = draft.files?.filter(isImage).length ?? 0
  const [choosing, choose] = useState<'context' | 'skill'>()
  const mismatch = !!draft.skill && draft.skill.agent !== skills?.agent
  const dictation = useDictation(field)
  const length = action ? 0 : [...draft.text.trim()].length
  const sources = draft.sources ?? []
  const blocked =
    mismatch || length > promptLimit || dictation.listening || images > 4 || (!!images && !toolsAvailable)
  const hasDraft = !!draft.text.trim() || !!draft.files?.length
  const label = action ?? (pending || queued ? 'Queue message' : 'Send message')
  const Icon = context?.icon ?? CircleDashed
  const attachment = !fixedContext && context && (
    <>
      {context.glyph ? <TwoToneIcon {...context.glyph} size={16} /> : <Icon />}
      <span>{context.id}</span>
      <span className="clip">{context.title}</span>
    </>
  )
  const mention = context?.mention ?? context?.id
  function submit() {
    if (blocked || loading || !hasDraft) return
    expand(false)
    send()
  }
  function closePicker() {
    choose(undefined)
    requestAnimationFrame(() => field.current?.focus())
  }
  const actions: MenuOption<'file' | 'mention' | 'code' | 'context' | 'skill'>[] = []
  if (addFiles) actions.push({ value: 'file', label: 'Attach files', icon: <Paperclip /> })
  if (listSources) actions.push({ value: 'context', label: 'Add context', icon: <Layers /> })
  if (skills) actions.push({ value: 'skill', label: 'Agent skills', icon: <BookOpen /> })
  actions.push({ value: 'code', label: 'Code block', icon: <CodeXml /> })
  if (mentionSearch || mention)
    actions.push({ value: 'mention', label: mentionSearch ?? 'Mention ' + mention, icon: <AtSign /> })
  const controls = (
    <>
      {picker}
      {!fixedContext && (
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
      )}
    </>
  )
  return (
    <>
      {choosing === 'skill' && skills && (
        <SkillPicker
          catalog={skills}
          current={draft.skill}
          close={closePicker}
          select={(skill) => {
            update({ skill })
            closePicker()
          }}
        />
      )}
      {choosing === 'context' && listSources && (
        <SourcePicker
          list={listSources}
          current={fixedContext || draft.context ? context?.href : undefined}
          sources={sources}
          close={closePicker}
          apply={(links) => {
            update({ sources: links })
            closePicker()
          }}
        />
      )}
      {dictation.confirm && (
        <Modal
          size="compact"
          title="Dictate a message"
          onClose={dictation.close}
          footer={
            <>
              <Button variant="pill" onClick={dictation.close}>
                Cancel
              </Button>
              <Button variant="primary" onClick={dictation.start}>
                Start dictation
              </Button>
            </>
          }
        >
          Your browser may send audio to its speech recognition service. Review the text before sending it to
          the Agent.
        </Modal>
      )}
      {queue}
      {draft.quote && (
        <div className="line cp-quote">
          <span className="cp-quoted" title={draft.quote}>
            {draft.quote}
          </span>
          <Button variant="quiet" aria-label="Remove quote" onClick={() => update({ quote: undefined })}>
            <X />
          </Button>
        </div>
      )}
      <div className="cp-attachments">
        {draft.skill && (
          <div className="line cp-attachment cp-skill">
            <Button
              variant="quiet"
              aria-label="Change skill"
              className="cp-skill-name"
              disabled={!skills}
              onClick={() => choose('skill')}
            >
              <BookOpen />
              <span className="clip">{draft.skill.name}</span>
            </Button>
            {mismatch && <span role="alert">Switch to {draft.skill.agent} or remove skill</span>}
            <Button
              variant="quiet"
              aria-label="Remove skill"
              onClick={() => {
                update({ skill: undefined })
                field.current?.focus()
              }}
            >
              <X />
            </Button>
          </div>
        )}
        {draft.context && context && attachment && (
          <div className="line cp-attachment" aria-live="polite">
            {context.href ? (
              <TooltipLink
                className="line cp-attachment-link"
                href={context.href}
                hint={'Open ' + context.title}
              >
                {attachment}
                <ArrowUpRight aria-hidden="true" />
              </TooltipLink>
            ) : (
              <span className="line cp-attachment-label" title={context.id + ' · ' + context.title}>
                {attachment}
              </span>
            )}
            {!action && (
              <Button variant="quiet" aria-label="Remove context" onClick={() => update({ context: false })}>
                <X />
              </Button>
            )}
          </div>
        )}
        {sources.map((link) => (
          <div key={link.href} className="line cp-attachment">
            <TooltipLink className="line cp-attachment-link" href={link.href} hint={link.title}>
              <Layers />
              <span>{link.id}</span>
              <span className="clip">{link.title}</span>
            </TooltipLink>
            <Button
              variant="quiet"
              aria-label={'Remove ' + link.title}
              onClick={() => update({ sources: sources.filter((item) => item.href !== link.href) })}
            >
              <X />
            </Button>
          </div>
        ))}
        <Attachments
          files={draft.files ?? []}
          remove={(id) => {
            update({ files: draft.files?.filter((f) => f.id !== id) })
            field.current?.focus()
          }}
        />
        <AnimatePresence initial={false}>
          {ai && (!!draft.files?.length || !!fileCount) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={transition}
            >
              <div className="cp-file-note" role="status">
                {images > 4
                  ? 'Attach up to four screenshots.'
                  : preview
                    ? 'Local preview · Files stay in this browser'
                    : images
                      ? toolsAvailable
                        ? 'Codex receives screenshots with this message'
                        : 'Choose Codex to send screenshots.'
                      : toolsAvailable
                        ? 'Codex works on text copies' +
                          (fileCount ? ' · ' + fileCount + ' in this chat' : '') +
                          (draft.files?.length ? ' · 32 KB per file' : '')
                        : 'Local preview only · Agent can’t read these files'}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <motion.div
        initial={false}
        animate={{ '--cp-grow': expanded ? 1 : 0 }}
        transition={transition}
        className="cp-editor"
        onKeyDownCapture={(e) => {
          if (
            e.key !== 'Escape' ||
            (e.target instanceof Element && !!e.target.closest('.cp-effort')) ||
            e.nativeEvent.isComposing ||
            e.defaultPrevented ||
            e.currentTarget.querySelector('.cp-mention-menu')
          )
            return
          if (dictation.notice) dictation.cancel()
          else if (expanded) expand(false)
          else return
          e.preventDefault()
          e.stopPropagation()
          field.current?.focus()
        }}
        onPasteCapture={(event) => {
          const files = event.clipboardData.files
          if (!addFiles || action || !Array.from(files).some((file) => file.type.startsWith('image/'))) return
          event.preventDefault()
          event.stopPropagation()
          addFiles(files)
        }}
      >
        {!action && (
          <Tooltip
            className="cp-expand"
            variant="quiet"
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse composer' : 'Expand composer'}
            hint={expanded ? 'Collapse composer' : 'Expand composer'}
            onClick={() => {
              expand(!expanded)
              field.current?.focus()
            }}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Tooltip>
        )}
        <MentionField
          {...{ field, draft, update, options, mentionSearch }}
          rich={!action}
          send={submit}
          placeholder={placeholder}
        />
        {length > promptLimit - 500 && (
          <small role="status" className="cp-limit">
            {length.toLocaleString()} / 12,000 characters
          </small>
        )}
        {dictation.notice && (
          <div className="line cp-speech">
            <span role="status">{dictation.notice}</span>
            <Button
              variant="quiet"
              className="end"
              aria-label={dictation.listening ? 'Cancel dictation' : 'Dismiss'}
              onClick={dictation.cancel}
            >
              <X />
            </Button>
          </div>
        )}
        <div className="line cp-actions">
          {!action && (
            <>
              {!menuFirst && controls}
              <Input
                hidden
                type="file"
                multiple
                ref={input}
                aria-label="Choose files"
                onChange={(e) => {
                  if (e.target.files) addFiles?.(e.target.files)
                  e.target.value = ''
                }}
              />
              <Dropdown
                className="quiet"
                align={menuFirst ? 'start' : 'end'}
                label={addFiles ? 'Add files and more' : 'More options'}
                trigger={<Plus />}
                options={actions}
                onSelect={(action) => {
                  if (action === 'file') input.current?.click()
                  else if (action === 'context' || action === 'skill') choose(action)
                  else if (action === 'code') field.current?.block()
                  else if (mentionSearch) field.current?.search()
                  else if (context) field.current?.mention(context)
                }}
              />
              {menuFirst && controls}
              <Tooltip
                variant="quiet"
                aria-label={dictation.listening ? 'Stop dictation' : 'Dictate'}
                hint={dictation.listening ? 'Stop dictation' : 'Dictate'}
                aria-pressed={dictation.listening}
                onClick={dictation.toggle}
              >
                {dictation.listening ? <MicOff /> : <Mic />}
              </Tooltip>
            </>
          )}
          {!pending && setActionTarget && <span className="cp-action-slot" ref={setActionTarget} />}
          {pending && (
            <Tooltip variant="quiet" aria-label="Stop response" hint="Stop response" onClick={stop}>
              <Square fill="currentColor" />
            </Tooltip>
          )}
          {(!pending || hasDraft) && (
            <Tooltip
              variant="quiet"
              className={hasDraft ? undefined : 'cp-idle-send'}
              aria-label={label}
              hint={label}
              disabled={loading || !hasDraft || blocked}
              onClick={submit}
            >
              <ArrowUp />
            </Tooltip>
          )}
        </div>
      </motion.div>
    </>
  )
}
