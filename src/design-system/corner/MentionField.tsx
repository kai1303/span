import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { EditorView } from '@tiptap/pm/view'
import { AnimatePresence, motion } from 'motion/react'
import { AtSign } from 'lucide-react'
import { useControlMotion } from '../motion'
import type { AgentContext, AgentDraft } from './agent'
import { insertMention, matchingMentions, mentionQuery, messageState, readMessage } from './mentions'
import './mentions.css'

export type MessageField = { focus: () => void; mention: (item: AgentContext) => void }
type Props = {
  field: Ref<MessageField>
  draft: AgentDraft
  placeholder: string
  options: readonly AgentContext[]
  update: (patch: Partial<AgentDraft>) => void
  send: () => void
}

export function MentionField({ field, draft, placeholder, options, update, send }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const [query, setQuery] = useState<ReturnType<typeof mentionQuery>>()
  const [active, highlight] = useState(0)
  const rows = query ? matchingMentions(options, query.query) : []
  const index = Math.min(active, rows.length - 1)
  const { reveal, interactive } = useControlMotion()

  function choose(item: AgentContext) {
    const editor = view.current!
    editor.dispatch(insertMention(editor.state, item, query))
    editor.focus()
  }
  useImperativeHandle(field, () => ({ focus: () => view.current?.focus(), mention: choose }))

  // Keep ProseMirror in charge of the caret, composition and native selection.
  // The parent only stores plain text and selected records, never editor DOM.
  const localParts = useRef(draft.parts)
  const onEdit = useRef(update)
  useLayoutEffect(() => {
    onEdit.current = update
  })
  useLayoutEffect(() => {
    const editor = new EditorView(host.current!, {
      state: messageState(draft),
      attributes: {
        role: 'textbox',
        'aria-label': 'Message',
        'aria-multiline': 'true',
        'data-initial': '',
        'aria-autocomplete': 'list',
        'aria-placeholder': placeholder,
      },
      dispatchTransaction(tr) {
        const state = editor.state.apply(tr)
        editor.updateState(state)
        if (tr.docChanged) {
          const message = readMessage(state.doc)
          localParts.current = message.parts
          onEdit.current(message)
        }
        if (tr.docChanged || tr.selectionSet) {
          setQuery(mentionQuery(state))
          highlight(0)
        }
      },
      handlePaste(editor, event) {
        const text = event.clipboardData?.getData('text/plain')
        if (text) editor.dispatch(editor.state.tr.insertText(text).scrollIntoView())
        return true
      },
      handleDrop: () => true,
    })
    view.current = editor
    return () => {
      editor.destroy()
      view.current = null
    }
  }, [])
  useLayoutEffect(() => {
    const editor = view.current!
    // Reset history on send, chat changes and externally chosen prompts.
    if (localParts.current !== draft.parts || editor.state.doc.textContent !== draft.text) {
      localParts.current = draft.parts
      editor.updateState(messageState(draft))
      setQuery(undefined)
    }
  }, [draft.text, draft.parts])
  useLayoutEffect(() => {
    const dom = view.current!.dom
    if (query) {
      dom.setAttribute('aria-controls', id)
      if (index >= 0) dom.setAttribute('aria-activedescendant', id + '-' + index)
      else dom.removeAttribute('aria-activedescendant')
      list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
    } else {
      dom.removeAttribute('aria-controls')
      dom.removeAttribute('aria-activedescendant')
    }
  }, [query, index, id])
  return (
    <>
      <div
        ref={host}
        className="cp-message-field"
        data-placeholder={draft.text ? '' : placeholder}
        onBlur={() => setQuery(undefined)}
        onKeyDownCapture={(event) => {
          if (event.nativeEvent.isComposing || view.current?.composing) return
          const key = event.key
          if (query && key === 'Escape') setQuery(undefined)
          else if (query && rows.length && (key === 'ArrowDown' || key === 'ArrowUp')) {
            highlight((index + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
          } else if (query && rows.length && !event.shiftKey && (key === 'Enter' || key === 'Tab'))
            choose(rows[index])
          else if (key === 'Enter') {
            const editor = view.current!
            if (event.shiftKey) editor.dispatch(editor.state.tr.insertText('\n').scrollIntoView())
            else if (query) setQuery(undefined)
            else if (!event.repeat) send()
          } else return
          event.preventDefault()
          event.stopPropagation()
        }}
      />
      <AnimatePresence>
        {query && (
          <motion.div
            {...reveal}
            className="cp-mention-menu ds-menu-list"
            ref={list}
            role="listbox"
            aria-label="Mentions"
            id={id}
            onMouseDown={(event) => event.preventDefault()}
          >
            {rows.length ? (
              rows.map((row, i) => {
                const Icon = row.icon ?? AtSign
                return (
                  <motion.div
                    key={row.href ?? row.id}
                    id={id + '-' + i}
                    role="option"
                    aria-selected={index === i}
                    className="ds-menu-row"
                    data-active={index === i || undefined}
                    whileTap={interactive.whileTap}
                    transition={interactive.transition}
                    onPointerMove={(e) => {
                      if (e.pointerType === 'mouse') highlight(i)
                    }}
                    onClick={() => choose(row)}
                  >
                    <Icon />
                    <span className="clip">{row.title}</span>
                    <small className="end clip">{row.id}</small>
                  </motion.div>
                )
              })
            ) : (
              <div className="ds-menu-empty" role="status">
                No matching mentions
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
