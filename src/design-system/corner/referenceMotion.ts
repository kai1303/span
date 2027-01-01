import { animate } from 'motion/mini'
import type { EditorView } from '@tiptap/pm/view'
import type { EditorState } from '@tiptap/pm/state'

// Motion only touches an inert overlay. The editor owns the real document,
// including selection, clipboard, scroll position, IME and undo history.
function snapshot(view: EditorView, pos: number) {
  const root = view.dom
  const host = root.parentElement
  const pill = view.nodeDOM(pos)
  if (!host || !(pill instanceof HTMLElement) || !pill.classList.contains('cp-reference')) return
  const style = getComputedStyle(root)
  const simple = root.scrollHeight <= parseFloat(style.lineHeight) * 1.5 && root.textContent.length <= 512
  const original = simple ? root : pill
  const box = original.getBoundingClientRect()
  const origin = host.getBoundingClientRect()
  const width = pill.offsetWidth
  if (!width || !box.height) return
  const layer = document.createElement('div')
  layer.className = 'cp-reference-motion'
  layer.inert = true
  layer.setAttribute('aria-hidden', 'true')
  Object.assign(layer.style, {
    font: style.font,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    color: style.color,
    top: box.top - origin.top + 'px',
    left: box.left - origin.left + 'px',
  })
  const copy = pill.cloneNode(true) as HTMLElement
  copy.style.transformOrigin = 'left center'
  if (!simple) copy.style.display = 'flex'
  if (simple) {
    for (const child of root.childNodes) layer.append(child === pill ? copy : child.cloneNode(true))
  } else layer.append(copy)
  return { original, simple, layer, copy, width, host }
}

let reduced: MediaQueryList | undefined
export function transitionReference(view: EditorView, next: EditorState) {
  const doc = view.state.doc
  const start = doc.content.findDiffStart(next.doc.content)
  reduced ??= window.matchMedia('(prefers-reduced-motion: reduce)')
  if (start == null || reduced.matches || view.composing) {
    view.updateState(next)
    return
  }
  const isReference = (node: typeof doc | null) => !!node?.attrs.record?.reference
  const removing = isReference(doc.nodeAt(start))
  const before = removing ? snapshot(view, start) : undefined
  view.updateState(next)
  const frame = before ?? (isReference(next.doc.nodeAt(start)) ? snapshot(view, start) : undefined)
  if (!frame) return
  const { original, simple, layer, copy, width, host } = frame
  host.append(layer)
  const sequence = (from: string, to: string) => (removing ? [to, from] : [from, to])
  const ease = [0.22, 0.72, 0.28, 1] as const
  const shift = animate(
    copy,
    {
      ...(simple && { marginRight: sequence(-(width + 4) + 'px', '0px') }),
      transform: sequence('scale(.96)', 'scale(1)'),
      clipPath: sequence('inset(0 100% 0 0 round 5px)', 'inset(0 0% 0 0 round 5px)'),
    },
    { duration: 0.15, ease },
  )
  const fade = animate(
    copy,
    { opacity: removing ? [1, 0] : [0, 1] },
    { duration: removing ? 0.1 : 0.15, ease },
  )
  const hidden = original.isConnected ? original.animate({ opacity: [0, 0] }, { duration: 150 }) : undefined
  function finish() {
    if (!layer.parentElement) return
    layer.remove()
    hidden?.cancel()
    shift.cancel()
    fade.cancel()
  }
  void shift.then(finish)
  return finish
}
