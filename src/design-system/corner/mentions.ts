import { Schema, type Node } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { history, undo, redo } from '@tiptap/pm/history'
import { keymap } from '@tiptap/pm/keymap'
import type { AgentContext, AgentDraft, MessagePart } from './agent.ts'

export const mentionText = (item: AgentContext) => '@' + (item.mention || item.id)

// Only selected records become atoms. Typed or pasted text stays literal.
const schema = new Schema({
  nodes: {
    doc: { content: 'inline*', whitespace: 'pre' },
    text: { group: 'inline' },
    mention: {
      group: 'inline',
      inline: true,
      atom: true,
      selectable: false,
      attrs: { record: {} },
      leafText: (node) => mentionText(node.attrs.record),
      toDOM(node) {
        const item: AgentContext = node.attrs.record
        return [
          'span',
          { class: 'cp-mention', title: item.title, contenteditable: 'false' },
          mentionText(item),
        ]
      },
    },
  },
})

export function messageState({ parts, text }: Pick<AgentDraft, 'text' | 'parts'>) {
  const doc = schema.node(
    'doc',
    null,
    (parts ?? [text])
      .filter(Boolean)
      .map((part) =>
        typeof part === 'string' ? schema.text(part) : schema.node('mention', { record: part }),
      ),
  )
  return EditorState.create({
    doc,
    selection: TextSelection.atEnd(doc),
    plugins: [history(), keymap({ 'Mod-z': undo, 'Mod-Shift-z': redo, 'Mod-y': redo })],
  })
}

export function readMessage(doc: Node) {
  const parts: MessagePart[] = []
  doc.forEach((node) => parts.push(node.isText ? node.text! : node.attrs.record))
  return { parts, text: doc.textContent }
}

export function mentionQuery({ selection, doc }: EditorState) {
  if (!selection.empty) return
  const to = selection.from
  const before = doc.textBetween(0, to, '', '\ufffc')
  const match = before.match(/(?:^|[\s([{])@([^@\n\ufffc]{0,64})$/u)
  if (!match) return
  return { from: to - match[1].length - 1, to, query: match[1] }
}

export function matchingMentions(items: readonly AgentContext[], query: string) {
  const words = query.toLowerCase().trim().split(/\s+/)
  return items
    .filter((item) => {
      const name = [item.id, item.title, item.mention, item.keywords].join(' ').toLowerCase()
      return words.every((word) => name.includes(word))
    })
    .slice(0, 12)
}

export function insertMention(
  state: EditorState,
  item: AgentContext,
  range: { from: number; to: number } = state.selection,
) {
  const { from, to } = range
  const { id, title, mention, href } = item
  const node = schema.node('mention', { record: { id, title, mention, href } })
  const before = state.doc.resolve(from).nodeBefore
  const prefix = before && !/[\s([{]$/u.test(before.textContent) ? [schema.text(' ')] : []
  const next = state.doc.resolve(to).nodeAfter?.text
  const space = next?.startsWith(' ') ? [] : [schema.text(' ')]
  const tr = state.tr.replaceWith(from, to, [...prefix, node, ...space])
  return tr.setSelection(TextSelection.create(tr.doc, from + prefix.length + 2)).scrollIntoView()
}
