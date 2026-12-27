import { useEffect, useId, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TableKit } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import Placeholder from '@tiptap/extension-placeholder'
import { AtSign, Heading2, List, ListChecks, Table2, CalendarDays, Quote } from 'lucide-react'
import { dateKey } from '../dates'
import {
  WritingLayer,
  FloatingFormattingToolbar,
  SlashCommandMenu,
  MentionPicker,
  TemplatePicker,
  type Reference,
  type WritingTemplate,
  type Suggestion,
} from './WritingMenus'
import { finishesEdit } from './inlineEdit'
import './writing.css'

export type RichTextProps = {
  value: string
  label: string
  placeholder?: string
  onChange: (value: string) => void
  onCommit?: () => void
  mentions: Reference[]
  templates: WritingTemplate[]
  today?: string
  disabled?: boolean
}

function trigger(editor: Editor) {
  const { empty, $from, from } = editor.state.selection
  if (!empty || $from.parent.type.spec.code) return
  const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc')
  const token = /(?:^|\s)([/@])([^\n@/]{0,48})$/.exec(before)
  if (!token) return
  return {
    symbol: token[1],
    query: token[2].toLowerCase(),
    range: { from: from - token[2].length - 1, to: from },
  }
}

export default function RichTextEditor({
  value,
  label,
  placeholder,
  onChange,
  onCommit,
  mentions,
  templates,
  today,
  disabled,
}: RichTextProps) {
  const [index, choose] = useState(0)
  const [dismissed, dismiss] = useState(false)
  const [focused, focus] = useState(false)
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: false }, heading: { levels: [1, 2, 3] } }),
      Markdown.configure({ markedOptions: { breaks: true } }),
      TableKit,
      TaskList,
      TaskItem,
      Placeholder.configure({ placeholder: placeholder ?? 'Write something…' }),
    ],
    content: value,
    contentType: 'markdown',
    editable: !disabled,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': label, 'aria-multiline': 'true', class: 'vx-prose' },
      handleClick: (_, __, event) => {
        if ((event.target as HTMLElement).closest('dialog')) return false
        const href = (event.target as HTMLElement).closest('a')?.getAttribute('href')
        if (href?.startsWith('#/') && (event.metaKey || event.ctrlKey)) {
          location.hash = href
          return true
        }
        return false
      },
    },
    onUpdate: ({ editor }) => {
      onChange(editor.getMarkdown())
      choose(0)
      dismiss(false)
    },
    onSelectionUpdate: () => {
      dismiss(false)
      choose(0)
    },
    onFocus: () => focus(true),
    onBlur: () => {
      focus(false)
      onCommit?.()
    },
  })
  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.isEditable === !!disabled)
      editor.setEditable(!disabled, false)
  }, [editor, disabled])
  useEffect(() => {
    if (editor && !editor.isDestroyed && value !== editor.getMarkdown())
      editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false })
  }, [editor, value])
  const token = editor && focused && !dismissed ? trigger(editor) : undefined
  const options: Suggestion[] = []
  if (editor && token) {
    const chain = () => editor.chain().focus().deleteRange(token.range)
    if (token.symbol === '@') {
      for (const ref of mentions) {
        if (![ref.label, ref.kind].join(' ').toLowerCase().includes(token.query)) continue
        options.push({
          label: ref.label,
          hint: ref.kind,
          icon: <AtSign />,
          run: () =>
            chain()
              .insertContent([
                { type: 'text', text: '@' + ref.label, marks: [{ type: 'link', attrs: { href: ref.href } }] },
                { type: 'text', text: ' ' },
              ])
              .run(),
        })
      }
    } else {
      const actions: Suggestion[] = [
        {
          label: 'Heading',
          hint: 'H2',
          icon: <Heading2 />,
          run: () => chain().setHeading({ level: 2 }).run(),
        },
        {
          label: 'Checklist',
          hint: 'Tasks',
          icon: <ListChecks />,
          run: () => chain().toggleTaskList().run(),
        },
        { label: 'Bullet list', hint: 'List', icon: <List />, run: () => chain().toggleBulletList().run() },
        {
          label: 'Table',
          hint: '3 × 3',
          icon: <Table2 />,
          run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
        },
        {
          label: 'Date',
          hint: 'Today',
          icon: <CalendarDays />,
          run: () =>
            chain()
              .insertContent(today ?? dateKey(new Date()))
              .run(),
        },
        { label: 'Quote', hint: 'Block', icon: <Quote />, run: () => chain().toggleBlockquote().run() },
      ]
      options.push(...actions.filter((item) => item.label.toLowerCase().includes(token.query)))
    }
  }
  const active = Math.min(index, options.length - 1)
  useEffect(() => {
    const dom = root.current?.querySelector('[role=textbox]')
    if (!dom) return
    if (token && active >= 0) {
      dom.setAttribute('aria-controls', id)
      dom.setAttribute('aria-activedescendant', id + active)
    } else {
      dom.removeAttribute('aria-controls')
      dom.removeAttribute('aria-activedescendant')
    }
  }, [editor, id, active, token])
  if (!editor) return null
  const Menu = token?.symbol === '@' ? MentionPicker : SlashCommandMenu
  const selection = focused && !editor.state.selection.empty && !dismissed
  return (
    <div
      ref={root}
      className="vx-editor"
      onKeyDownCapture={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape' && (selection || token)) {
          e.stopPropagation()
          e.preventDefault()
          dismiss(true)
          return
        }
        if (onCommit && focused && !(token && options.length) && finishesEdit(e.nativeEvent)) {
          e.preventDefault()
          e.stopPropagation()
          editor.view.dom.blur()
          return
        }
        if (!token || !options.length || !['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)) return
        e.stopPropagation()
        e.preventDefault()
        if (e.key === 'Enter') options[active].run()
        else choose((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
      }}
    >
      <EditorContent editor={editor} />
      <div className="line vx-write-tools">
        <small>/ Commands · @ Mention</small>
        {!disabled && templates.length > 0 && (
          <TemplatePicker
            templates={templates}
            insert={(body) =>
              editor
                .chain()
                .focus('end')
                .insertContentAt(editor.state.doc.content.size, body, { contentType: 'markdown' })
                .run()
            }
          />
        )}
      </div>
      {selection && (
        <WritingLayer editor={editor} above>
          <FloatingFormattingToolbar editor={editor} />
        </WritingLayer>
      )}
      {token && (options.length > 0 || !token.query) && (
        <WritingLayer editor={editor}>
          <Menu items={options} {...{ active, choose, id }} />
        </WritingLayer>
      )}
    </div>
  )
}
