import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { TextSelection } from '@tiptap/pm/state'
import { highlightCode } from '../replies/code/syntax-highlight'
import { codeLanguage } from '../replies/code/codeLanguage'
import { codeNode } from './mentions'

export function insertBlock(editor: EditorView, language = '', pasted?: string) {
  const {
    doc,
    selection: { from, to, $from },
    tr,
  } = editor.state
  if ($from.parent.type.name === 'code') {
    editor.dispatch(tr.setSelection(TextSelection.create(doc, $from.after())))
  } else {
    const code = pasted ?? doc.textBetween(from, to)
    const block = codeNode(code, language)
    tr.replaceWith(from, to, block)
    const pos = from + block.nodeSize - (pasted === undefined ? 1 : 0)
    editor.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)).scrollIntoView())
  }
  editor.focus()
}

export function indentCode(editor: EditorView, outdent: boolean) {
  const {
    selection: { $from, $to },
    tr,
  } = editor.state
  if ($from.parent.type.name !== 'code' || !$from.sameParent($to)) return false
  const text = $from.parent.textContent
  const first = text.slice(0, $from.parentOffset).lastIndexOf('\n') + 1
  const lines = text.slice(first, $to.parentOffset).split('\n')
  let offset = first
  for (const line of lines) {
    const pos = tr.mapping.map($from.start() + offset)
    const spaces = text.slice(offset).match(/^(?: {1,2}|\t)/)?.[0]
    if (!outdent) tr.insertText('  ', pos)
    else if (spaces) tr.delete(pos, pos + spaces.length)
    offset += line.length + 1
  }
  editor.dispatch(tr.scrollIntoView())
  return true
}

export function decorateCode(editor: EditorView) {
  const { doc } = editor.state
  if (editor.props.decorations) editor.setProps({ decorations: undefined })
  if (doc.content.size > 24000 || !doc.content.content.some((node) => node.type.name === 'code')) return
  const timer = setTimeout(() => {
    const jobs: Promise<void>[] = []
    const marks: Decoration[] = []
    doc.forEach((node, offset) => {
      if (node.type.name !== 'code') return
      const code = node.textContent
      const language = codeLanguage(code, node.attrs.language)
      jobs.push(
        highlightCode(code, language).then((lines) => {
          let pos = offset + 1
          for (const line of lines) {
            for (const { content, role } of line) {
              if (role && content)
                marks.push(Decoration.inline(pos, pos + content.length, { class: 'ar-code-token--' + role }))
              pos += content.length
            }
            pos++
          }
        }),
      )
    })
    void Promise.all(jobs)
      .then(() => {
        if (editor.isDestroyed || doc !== editor.state.doc) return
        const decorations = DecorationSet.create(doc, marks)
        editor.setProps({ decorations: () => decorations })
      })
      .catch(() => {
        /* Keep plain code when the grammar is unavailable. */
      })
  }, 120)
  return () => clearTimeout(timer)
}
