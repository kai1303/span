import {
  createContext,
  useCallback,
  useContext,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { AnimatePresence } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'
import github from '@iconify-icons/simple-icons/github'
import { logo } from '../logoData'
import { Anchor, Button } from '../primitives'
import { Layer } from '../primitives/Layer'
import type { AgentContext } from './agent'
import { referenceLabel, referenceName } from './mentions'
import './references.css'

export const referenceStyle = { '--cp-github': 'url("' + logo(github) + '")' } as CSSProperties
const Catalog = createContext<readonly AgentContext[]>([])
export const ReferencePreview = createContext<(el: HTMLElement) => void>(() => {})

export function WorkReferences({
  options,
  children,
}: {
  options: readonly AgentContext[]
  children: ReactNode
}) {
  const id = useId()
  const anchor = useRef<HTMLElement | null>(null)
  const [target, setTarget] = useState<HTMLElement>()
  const close = useCallback((restore = true) => {
    setTarget(undefined)
    const el = anchor.current
    if (restore) (el?.closest<HTMLElement>('.ProseMirror') ?? el)?.focus({ preventScroll: true })
  }, [])
  const open = useCallback((el: HTMLElement) => {
    anchor.current = el
    setTarget((previous) => (previous === el ? undefined : el))
  }, [])
  // Resolve destinations from the current workspace, never from saved draft attributes.
  const item =
    target &&
    options.find(
      (row) => row.reference && row.reference === target.dataset.reference && row.id === target.dataset.id,
    )
  const href = item?.previewHref ?? item?.href
  return (
    <Catalog.Provider value={options}>
      <ReferencePreview.Provider value={open}>{children}</ReferencePreview.Provider>
      <AnimatePresence>
        {item && (
          <Layer
            anchor={anchor}
            id={id}
            key={id}
            dialog
            label={referenceLabel(item)}
            close={close}
            className="cp-reference-preview"
          >
            <div className="cp-reference-head">
              <span className="cp-reference-mark" data-reference={item.reference} style={referenceStyle} />
              <strong>{referenceName(item)}</strong>
              {href && (
                <Anchor
                  href={href}
                  aria-label={'Open ' + referenceName(item)}
                  target={href.startsWith('https://') ? '_blank' : undefined}
                  rel="noopener noreferrer"
                  onClick={() => close(false)}
                >
                  <ArrowUpRight size={15} />
                </Anchor>
              )}
            </div>
            {item.title !== item.id && <div>{item.title}</div>}
            {item.summary && <small>{item.summary}</small>}
          </Layer>
        )}
      </AnimatePresence>
    </Catalog.Provider>
  )
}

export function WorkPill({ item }: { item: AgentContext }) {
  const show = useContext(ReferencePreview)
  return (
    <Button
      className="cp-mention cp-reference"
      data-reference={item.reference}
      data-id={item.id}
      aria-label={referenceLabel(item)}
      aria-haspopup="dialog"
      style={referenceStyle}
      onClick={(event) => show(event.currentTarget)}
    >
      <span>{referenceName(item)}</span>
    </Button>
  )
}

// Saved Factory turns contain text only. Only decorate exact, unambiguous
// references still visible in this workspace, and never attach them as evidence.
export function ReferenceText({ text }: { text: string }) {
  const options = useContext(Catalog)
  if (!text.includes('@') || !options.length) return text
  const result: ReactNode[] = []
  let offset = 0
  for (const match of text.matchAll(/(?:^|[\s([{])@/gu)) {
    const start = match.index + match[0].length - 1
    const tail = text.slice(start + 1)
    const candidates = options.filter(
      (item) =>
        item.reference &&
        tail.startsWith(item.id) &&
        (!tail[item.id.length] || /[\s.,!?:;)\]}]/.test(tail[item.id.length])),
    )
    if (candidates.length !== 1 || start < offset) continue
    const item = candidates[0]
    result.push(text.slice(offset, start), <WorkPill key={start} item={item} />)
    offset = start + 1 + item.id.length
  }
  return [...result, text.slice(offset)]
}
