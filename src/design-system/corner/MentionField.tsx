import { TwoToneIcon } from '../TwoToneIcon'
import {
  Fragment,
  useContext,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from 'react'
import { ReferencePreview, referenceStyle } from './WorkReference'
import { transitionReference } from './referenceMotion'
import { decorateCode, insertBlock, indentCode } from './codeDecorations'
import { pastedCode } from './promptCode'
import { EditorView } from '@tiptap/pm/view'
import { AnimatePresence, motion } from 'motion/react'
import { AtSign } from 'lucide-react'
import { useControlMotion } from '../motion'
import type { AgentContext, AgentDraft } from './agent'
import {
  messageNodes,
  insertMention,
  matchingMentions,
  mentionQuery,
  messageState,
  readMessage,
  removeReference,
} from './mentions'
import './mentions.css'

export type MessageField = {
  block: () => void
  dictate: (text: string) => void
  focus: () => void
  mention: (item: AgentContext) => void
  search: () => void
}
type Props = {
  rich?: boolean
  field: Ref<MessageField>
  draft: AgentDraft
  placeholder: string
  options: readonly AgentContext[]
  mentionSearch?: string
  update: (patch: Partial<AgentDraft>) => void
  send: () => void
}

export function MentionField({
  rich,
  field,
  draft,
  placeholder,
  options,
  update,
  send,
  mentionSearch,
}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const preview = useContext(ReferencePreview)
  const finish = useRef<(() => void) | undefined>(undefined)
  const [query, setQuery] = useState<ReturnType<typeof mentionQuery>>()
  const [active, highlight] = useState(0)
  const rows = query ? matchingMentions(options, query.query) : []
  const index = Math.min(active, rows.length - 1)
  const { reveal, interactive } = useControlMotion()

  function choose(item: AgentContext) {
    const editor = view.current!
    if (editor.state.selection.$from.parent.type.name === 'code')
      editor.dispatch(editor.state.tr.insertText('@' + (item.mention ?? item.id)))
    else editor.dispatch(insertMention(editor.state, item, query))
    editor.focus()
  }
  useImperativeHandle(field, () => ({
    focus: () => view.current?.focus(),
    mention: choose,
    search: () => {
      const editor = view.current!
      const { selection, doc, tr } = editor.state
      const before = doc.textBetween(0, selection.from, '', '\ufffc')
      const current = mentionQuery(editor.state)
      if (current) setQuery(current)
      else editor.dispatch(tr.insertText(/\S$/.test(before) ? ' @' : '@').scrollIntoView())
      editor.focus()
    },
    block: () => insertBlock(view.current!),
    dictate: (text) => {
      const editor = view.current!
      const {
        doc,
        selection: { from, to },
      } = editor.state
      const prefix = from && !/\s/.test(doc.textBetween(from - 1, from, '', '@')) ? ' ' : ''
      const suffix =
        to < doc.content.size && !/^[\s.,!?]/.test(doc.textBetween(to, to + 1, '', '@')) ? ' ' : ''
      editor.dispatch(editor.state.tr.insertText(prefix + text + suffix).scrollIntoView())
      editor.focus()
    },
  }))

  useLayoutEffect(() => {
    view.current?.dom.setAttribute('aria-placeholder', placeholder)
  }, [placeholder])

  // Keep ProseMirror in charge of the caret, composition and native selection.
  // The parent only stores plain text and selected records, never editor DOM.
  const localParts = useRef(draft.parts)
  const searchable = useRef(false)
  const onEdit = useRef(update)
  useLayoutEffect(() => {
    searchable.current = !!mentionSearch || options.length > 0
    onEdit.current = update
  })
  useLayoutEffect(() => {
    const editor = new EditorView(host.current!, {
      state: messageState(draft, rich),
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
        if (tr.docChanged) {
          finish.current?.()
          finish.current = transitionReference(editor, state)
        } else editor.updateState(state)
        if (tr.docChanged) {
          const message = readMessage(state.doc)
          localParts.current = message.parts
          onEdit.current(message)
        }
        if (tr.docChanged || tr.selectionSet) {
          setQuery(searchable.current ? mentionQuery(state) : undefined)
          highlight(0)
        }
      },
      handleDOMEvents: {
        beforeinput(editor, event) {
          const { inputType, isComposing } = event
          if (
            isComposing ||
            !event.cancelable ||
            !['deleteContentBackward', 'deleteContentForward'].includes(inputType)
          )
            return false
          const tr = removeReference(editor.state, inputType === 'deleteContentBackward')
          if (!tr) return false
          event.preventDefault()
          editor.dispatch(tr)
          return true
        },
      },
      handlePaste(editor, event) {
        const text = event.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n')
        if (!text) return true
        const plain = rich && editor.state.selection.$from.parent.type.name !== 'code'
        const language = plain && pastedCode(text)
        if (language) insertBlock(editor, language, text)
        else if (plain && text.includes('```')) {
          const { selection, tr } = editor.state
          editor.dispatch(tr.replaceWith(selection.from, selection.to, messageNodes(text)).scrollIntoView())
        } else editor.dispatch(editor.state.tr.insertText(text).scrollIntoView())
        return true
      },
      handleDrop: () => true,
    })
    view.current = editor
    return () => {
      finish.current?.()
      editor.destroy()
      view.current = null
    }
  }, [])
  useLayoutEffect(() => {
    const editor = view.current!
    // Reset history on send, chat changes and externally chosen prompts.
    if (localParts.current !== draft.parts || readMessage(editor.state.doc).text !== draft.text) {
      finish.current?.()
      localParts.current = draft.parts
      editor.updateState(messageState(draft, rich))
      setQuery(undefined)
    }
  }, [draft.text, draft.parts])
  useLayoutEffect(() => {
    if (rich) return decorateCode(view.current!)
  }, [draft.text, draft.parts, rich])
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
        style={referenceStyle}
        onMouseDownCapture={(event) => {
          if ((event.target as Element).closest('.cp-reference')) event.preventDefault()
        }}
        onClick={(event) => {
          const pill = (event.target as Element).closest<HTMLElement>('.cp-reference')
          if (pill) preview(pill)
        }}
        data-placeholder={draft.text ? '' : placeholder}
        onBlur={() => setQuery(undefined)}
        onKeyDownCapture={(event) => {
          if (event.nativeEvent.isComposing || view.current?.composing) return
          const key = event.key
          const pill = (event.target as Element).closest<HTMLElement>('.cp-reference')
          if (pill && (key === 'Enter' || key === ' ')) preview(pill)
          else if (
            (key === 'Backspace' || key === 'Delete') &&
            !event.altKey &&
            !event.metaKey &&
            !event.ctrlKey
          ) {
            const editor = view.current!
            const tr = removeReference(editor.state, key === 'Backspace')
            if (!tr) return
            editor.dispatch(tr)
          } else if (query && key === 'Escape') setQuery(undefined)
          else if (query && rows.length && (key === 'ArrowDown' || key === 'ArrowUp')) {
            highlight((index + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
          } else if (query && rows.length && !event.shiftKey && (key === 'Enter' || key === 'Tab'))
            choose(rows[index])
          else if (key === 'Tab' && indentCode(view.current!, event.shiftKey)) {
            // The editor handled the selected code lines.
          } else if (key === 'Enter') {
            const editor = view.current!
            const { selection } = editor.state
            if (
              event.shiftKey ||
              (rich && !event.metaKey && !event.ctrlKey && selection.$from.parent.type.name === 'code')
            )
              editor.dispatch(editor.state.tr.insertText('\n').scrollIntoView())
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
            aria-label={mentionSearch ?? 'Mentions'}
            id={id}
            onMouseDown={(event) => event.preventDefault()}
          >
            {rows.length ? (
              rows.map((row, i) => {
                const Icon = row.icon ?? AtSign
                return (
                  <Fragment key={row.href ?? row.mentionGroup + ':' + row.id}>
                    {row.mentionGroup && row.mentionGroup !== rows[i - 1]?.mentionGroup && (
                      <div className="cp-mention-heading" role="presentation">
                        {row.mentionGroup}
                      </div>
                    )}
                    <motion.div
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
                      {row.reference ? (
                        <span
                          className="cp-reference-mark"
                          data-reference={row.reference}
                          style={referenceStyle}
                        />
                      ) : row.glyph ? (
                        <TwoToneIcon {...row.glyph} size={16} />
                      ) : (
                        <Icon />
                      )}
                      <span className="clip">{row.title}</span>
                      <small className="end clip">{row.detail ?? row.id}</small>
                    </motion.div>
                  </Fragment>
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
