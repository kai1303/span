import './writing.css'
import { Tooltip } from './Tooltip'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Editor } from '@tiptap/react'
import { motion } from 'motion/react'
import { Bold, Italic, Strikethrough, Code, List, Heading2, Files } from 'lucide-react'
import { MotionButton } from './actions'
import { Dropdown } from './Menus'
import { useControlMotion } from '../motion'
import { positionLayer } from '../placement'
export type Reference = { label: string; kind: string; href: string }
export type WritingTemplate = { label: string; body: string }

export function TemplatePicker({
  templates,
  insert,
}: {
  templates: WritingTemplate[]
  insert: (body: string) => void
}) {
  return (
    <Dropdown
      label="Insert template"
      trigger={
        <>
          <Files />
          Templates
        </>
      }
      options={templates.map((t) => ({ label: t.label, value: t.body }))}
      onSelect={insert}
    />
  )
}
export function WritingLayer({
  editor,
  above,
  children,
}: {
  editor: Editor
  above?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const { reveal } = useControlMotion()
  useLayoutEffect(() => {
    const panel = ref.current!
    panel.showPopover()
    function place() {
      if (editor.isDestroyed) return
      const pos = editor.view.coordsAtPos(editor.state.selection.from)
      const viewport = { width: window.innerWidth, height: window.innerHeight }
      const placement =
        above && pos.top > panel.offsetHeight + 12
          ? { x: pos.left - 10, y: pos.top - panel.offsetHeight - 7 }
          : 'start'
      const p = positionLayer(
        placement,
        pos,
        { width: panel.offsetWidth, height: panel.offsetHeight },
        viewport,
      )
      panel.style.left = p.x + 'px'
      panel.style.top = p.y + 'px'
    }
    place()
    editor.on('selectionUpdate', place)
    const observer = new ResizeObserver(place)
    observer.observe(panel)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      editor.off('selectionUpdate', place)
      observer.disconnect()
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      panel.hidePopover()
    }
  }, [editor, above])
  return (
    <motion.div
      {...reveal}
      ref={ref}
      popover="manual"
      className="ds-popover vx-writing-layer"
      onMouseDown={(e) => e.preventDefault()}
    >
      {children}
    </motion.div>
  )
}
export function FloatingFormattingToolbar({ editor }: { editor: Editor }) {
  const { interactive } = useControlMotion()
  const controls = [
    ['Bold', Bold, 'bold', () => editor.chain().focus().toggleBold().run()],
    ['Italic', Italic, 'italic', () => editor.chain().focus().toggleItalic().run()],
    ['Strikethrough', Strikethrough, 'strike', () => editor.chain().focus().toggleStrike().run()],
    ['Code', Code, 'code', () => editor.chain().focus().toggleCode().run()],
    ['Heading', Heading2, 'heading', () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
    ['Bullets', List, 'bulletList', () => editor.chain().focus().toggleBulletList().run()],
  ] as const
  return (
    <div role="toolbar" aria-label="Text formatting" className="line vx-format">
      {controls.map(([label, Icon, mark, run]) => (
        <Tooltip
          {...interactive}
          variant="quiet"
          aria-pressed={editor.isActive(mark)}
          aria-label={label}
          hint={label}
          key={label}
          onClick={run}
        >
          <Icon />
        </Tooltip>
      ))}
    </div>
  )
}
export type Suggestion = { label: string; hint: string; run: () => void; icon: ReactNode }
type Choices = { items: Suggestion[]; active: number; choose: (i: number) => void; id: string }
function ChoicesList({ items, active, choose, id, label }: Choices & { label: string }) {
  const { interactive } = useControlMotion()
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <div className="vx-suggestions" ref={list} role="listbox" id={id} aria-label={label}>
      <small>{items.length ? label : 'No matches'}</small>
      {items.map((item, i) => (
        <MotionButton
          {...interactive}
          role="option"
          tabIndex={-1}
          aria-selected={i === active}
          id={id + i}
          key={i}
          className="line"
          onPointerMove={() => choose(i)}
          onClick={item.run}
        >
          {item.icon}
          <span className="clip">{item.label}</span>
          <small className="end">{item.hint}</small>
        </MotionButton>
      ))}
    </div>
  )
}
export function SlashCommandMenu(props: Choices) {
  return <ChoicesList {...props} label="Insert block" />
}
export function MentionPicker({ label = 'Mention a record', ...props }: Choices & { label?: string }) {
  return <ChoicesList {...props} label={label} />
}
