import { codeRanges } from './promptCode.ts'
import { Schema, type Node } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { closeHistory, history, undo, redo } from '@tiptap/pm/history'
import { keymap } from '@tiptap/pm/keymap'
import type { AgentContext, AgentDraft, MessagePart } from './agent.ts'

export const mentionText = (item: AgentContext) => '@' + (item.mention || item.id)
export const referenceName = (item: AgentContext) =>
  item.reference === 'ticket' && item.detail ? item.detail : item.id

// Only selected records become atoms. Typed or pasted text stays literal.
const schema = new Schema({
  nodes: {
    doc: { content: 'inline*', whitespace: 'pre' },
    text: { group: 'inline' },
    code: {
      group: 'inline',
      inline: true,
      content: 'text*',
      code: true,
      selectable: false,
      attrs: { language: { default: '' } },
      toDOM: () => ['span', { class: 'cp-code', spellcheck: 'false' }, 0],
    },
    mention: {
      group: 'inline',
      inline: true,
      atom: true,
      selectable: false,
      attrs: { record: {} },
      leafText: (node) => mentionText(node.attrs.record),
      toDOM(node) {
        const item: AgentContext = node.attrs.record
        if (item.reference)
          return [
            'span',
            {
              class: 'cp-mention cp-reference',
              'data-reference': item.reference,
              'data-id': item.id,
              role: 'button',
              tabindex: '0',
              'aria-haspopup': 'dialog',
              'aria-label': referenceLabel(item),
              contenteditable: 'false',
            },
            ['span', {}, referenceName(item)],
          ]
        return [
          'span',
          { class: 'cp-mention', title: item.title, contenteditable: 'false' },
          mentionText(item),
        ]
      },
    },
  },
})

export function codeNode(code: string, language: string) {
  return schema.node('code', { language }, code ? schema.text(code) : undefined)
}

export function messageNodes(text: string) {
  let pos = 0
  const result: Node[] = []
  for (const block of codeRanges(text)) {
    if (block.from > pos) result.push(schema.text(text.slice(pos, block.from)))
    result.push(codeNode(block.code, block.language))
    pos = block.to
  }
  if (pos < text.length) result.push(schema.text(text.slice(pos)))
  return result
}

export function messageState({ parts, text }: Pick<AgentDraft, 'text' | 'parts'>, rich = false) {
  const doc = schema.node(
    'doc',
    null,
    (parts ?? [text])
      .filter(Boolean)
      .flatMap((part) =>
        typeof part === 'string'
          ? rich
            ? messageNodes(part)
            : schema.text(part)
          : schema.node('mention', { record: part }),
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
  doc.forEach((node, _, index) => {
    if (node.type.name === 'mention') return parts.push(node.attrs.record)
    if (node.isText) return parts.push(node.text!)
    const prev = doc.maybeChild(index - 1)
    const next = doc.maybeChild(index + 1)
    const before = prev && (prev.type.name === 'code' || !prev.textContent.endsWith('\n')) ? '\n' : ''
    const after = next && !next.textContent.startsWith('\n') && next.type.name !== 'code' ? '\n' : ''
    parts.push(before + '```' + node.attrs.language + '\n' + node.textContent + '\n```' + after)
  })
  return { parts, text: parts.map((part) => (typeof part === 'string' ? part : mentionText(part))).join('') }
}

export function mentionQuery({ selection, doc }: EditorState) {
  if (!selection.empty || selection.$from.parent.type.name === 'code') return
  const to = selection.from
  const before = doc.textBetween(0, to, '', '\ufffc')
  const match = before.match(/(?:^|[\s([{])@([^@\n\ufffc]{0,64})$/u)
  if (!match) return
  return { from: to - match[1].length - 1, to, query: match[1] }
}

export function matchingMentions(items: readonly AgentContext[], query: string) {
  const words = query.toLowerCase().trim().split(/\s+/)
  const matches = items.filter((item) => {
    const name = [item.id, item.title, item.mention, item.keywords, item.mentionGroup].join(' ').toLowerCase()
    return words.every((word) => name.includes(word))
  })
  // Keep both groups reachable even when there are many matching tickets.
  const groups = new Set(matches.map((item) => item.mentionGroup))
  if (groups.size < 2) return matches.slice(0, 12)
  return [...groups].flatMap((group) => matches.filter((m) => m.mentionGroup === group).slice(0, 6))
}

export function insertMention(
  state: EditorState,
  item: AgentContext,
  range: { from: number; to: number } = state.selection,
) {
  const { from, to } = range
  const { id, title, mention, href, reference } = item
  const record = {
    id,
    title,
    mention,
    href,
    reference,
    ...(reference === 'ticket' && { detail: item.detail }),
  }
  const node = schema.node('mention', { record })
  const before = state.doc.resolve(from).nodeBefore
  const prefix = before && !/[\s([{]$/u.test(before.textContent) ? [schema.text(' ')] : []
  const next = state.doc.resolve(to).nodeAfter?.text
  const space = next?.startsWith(' ') ? [] : [schema.text(' ')]
  const tr = state.tr.replaceWith(from, to, [...prefix, node, ...space])
  if (reference) closeHistory(tr)
  return tr.setSelection(TextSelection.create(tr.doc, from + prefix.length + 2)).scrollIntoView()
}

export function referenceLabel(item: AgentContext) {
  const kind = item.reference === 'ticket' ? 'Ticket' : item.reference === 'github' ? 'GitHub' : 'Repository'
  return [kind, referenceName(item), item.id !== item.title && item.title].filter(Boolean).join(' · ')
}

// A reference and the separator inserted with it form one keyboard deletion.
export function removeReference(state: EditorState, backward: boolean) {
  const { doc, selection } = state
  if (!selection.empty || selection.$from.parent.type.name === 'code') return
  const { from } = selection
  const space = backward && from > 0 && doc.textBetween(from - 1, from) === ' '
  const start = backward ? from - (space ? 2 : 1) : from
  if (start < 0 || !doc.nodeAt(start)?.attrs.record?.reference) return
  const end = start + 1
  const separate = start === 0 || /\s/.test(doc.textBetween(start - 1, start))
  const trailing = end < doc.content.size && doc.textBetween(end, end + 1) === ' '
  return closeHistory(
    state.tr.delete(start, end + (trailing && (space || separate) ? 1 : 0)),
  ).scrollIntoView()
}
