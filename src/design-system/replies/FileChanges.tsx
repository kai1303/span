import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { motion } from 'motion/react'
import { Button } from '../primitives/actions'
import { useControlMotion } from '../motion'
import './fileChanges.css'

type Counts = { added: number; removed: number }
type Change = Counts & {
  path: string
  chunks: { added: boolean; removed: boolean; value: string; lineNumber?: number }[]
}

export function ChangeStats({ added, removed }: Counts) {
  return (
    <span className="ar-change-stats">
      <span>+{added}</span>
      <span>-{removed}</span>
    </span>
  )
}

export function FileDiff({ file }: { file: Change }) {
  let before = 0
  let after = 0
  return (
    <div className="ar-file-diff">
      {file.chunks.map((chunk, index) => {
        const kind = chunk.added ? 'add' : chunk.removed ? 'remove' : undefined
        const lines = chunk.value.replace(/\n$/, '').split('\n')
        return lines.map((line, i) => {
          if (!chunk.added) before++
          if (!chunk.removed) after++
          return (
            <div key={index + ':' + i} data-change={kind}>
              <span aria-hidden>{chunk.lineNumber ?? (chunk.removed ? before : after)}</span>
              <span>{chunk.added ? '+' : chunk.removed ? '-' : ' '}</span>
              <span>{line}</span>
            </div>
          )
        })
      })}
    </div>
  )
}

function Preview({ file, open, children }: { file?: Change; open: () => void; children: ReactNode }) {
  const [visible, show] = useState(false)
  const timer = useRef<number>(undefined)
  const row = useRef<HTMLDivElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const { update } = useControlMotion()
  const cancel = () => window.clearTimeout(timer.current)
  const close = () => {
    cancel()
    show(false)
  }
  const schedule = () => {
    cancel()
    timer.current = window.setTimeout(() => show(true), 800)
  }
  useEffect(() => cancel, [])
  useLayoutEffect(() => {
    const box = preview.current
    const target = row.current
    if (!visible || !box || !target) return
    const rect = target.getBoundingClientRect()
    const width = Math.max(rect.width - 64, Math.min(rect.width, 290))
    box.style.width = width + 'px'
    box.style.left = rect.left + (rect.width - width) / 2 + 'px'
    box.showPopover()
    const above = rect.top - 8
    const below = window.innerHeight - rect.bottom - 8
    const top = above >= box.offsetHeight || above >= below
    box.style.maxHeight = (top ? above : below) + 'px'
    box.style.top = (top ? rect.top - box.offsetHeight : rect.bottom) + 'px'
    const dismiss = () => show(false)
    const scroll = (event: Event) => {
      if (!box.contains(event.target as Node)) dismiss()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      dismiss()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', dismiss)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', dismiss)
      box.hidePopover()
    }
  }, [visible])
  if (!file) return children
  return (
    <div
      ref={row}
      className="ar-change-entry"
      onPointerLeave={close}
      onBlur={close}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') schedule()
      }}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) schedule()
      }}
      onClickCapture={close}
    >
      {children}
      {visible && (
        <div ref={preview} popover="manual" className="ar-change-preview" aria-label={file.path}>
          <motion.div {...update} onMouseDown={(e) => e.preventDefault()} onClick={open}>
            <div className="ar-change-cap">
              <span>{file.path}</span>
              <ChangeStats {...file} />
            </div>
            <FileDiff file={file} />
          </motion.div>
        </div>
      )}
    </div>
  )
}

function FileRow({ file, open }: { file: Change; open: () => void }) {
  const split = file.path.lastIndexOf('/') + 1
  return (
    <Preview file={file} open={open}>
      <Button className="ar-change-row" onClick={open} aria-label={file.path}>
        <span className="ar-change-path">
          <span>{file.path.slice(0, split)}</span>
          {file.path.slice(split)}
        </span>
        <ChangeStats {...file} />
      </Button>
    </Preview>
  )
}

export function FileChanges<T extends Change>({
  files,
  open,
  actionLabel,
  compact,
}: {
  files: T[]
  open: (file?: T) => void
  actionLabel?: string
  compact?: { heading?: string; preview?: string }
}) {
  const [listed, list] = useState(false)
  const [expanded, expand] = useState(false)
  const { transition, reveal } = useControlMotion()
  const id = useId()
  const extra = files.length - 3
  const single = files.length === 1 ? files[0] : undefined
  const label = actionLabel ?? (files.length ? 'View changes' : 'View files')
  const title = single
    ? 'Edited ' + single.path.split('/').at(-1)
    : files.length
      ? 'Edited ' + files.length + ' files'
      : 'No file changes'
  const collapsible = !!compact && files.length > 0
  const heading = compact?.heading || title
  return (
    <motion.div {...reveal} className="ar-changes" data-compact={compact ? true : undefined}>
      <Preview file={compact ? undefined : single} open={() => open(single)}>
        <div className="ar-change-head">
          <Button
            className="ar-change-summary"
            aria-label={heading}
            aria-expanded={collapsible ? listed : undefined}
            aria-controls={collapsible ? id : undefined}
            onClick={() => (collapsible ? list(!listed) : open(single))}
          >
            {collapsible ? (
              <motion.span
                className="ar-file-caret"
                animate={{ rotate: listed ? 90 : 0 }}
                transition={transition}
              >
                <ChevronRight size={15} />
              </motion.span>
            ) : (
              <span className="ar-change-icon">
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                >
                  <rect x="4" y="4" width="16" height="16" rx="3" />
                  <path d="M9.5 10h5M12 7.5v5M9.5 16h5" />
                </svg>
              </span>
            )}
            <span className="ar-change-info">
              <span>{heading}</span>
              {files.length > 0 && (
                <span className="ar-change-sub">
                  {compact?.heading ? (
                    <span>{title}</span>
                  ) : (
                    <ChangeStats
                      added={files.reduce((n, f) => n + f.added, 0)}
                      removed={files.reduce((n, f) => n + f.removed, 0)}
                    />
                  )}
                  <span>
                    {collapsible ? (
                      listed ? (
                        'Hide files'
                      ) : (
                        'Show files'
                      )
                    ) : (
                      <>
                        {label}
                        <ArrowUpRight size={16} />
                      </>
                    )}
                  </span>
                </span>
              )}
            </span>
          </Button>
          <Button variant="pill" onClick={() => open()}>
            {label}
          </Button>
        </div>
      </Preview>
      {compact?.preview && <div className="ar-change-description">{compact.preview}</div>}
      {(collapsible || files.length > 1) && (
        <div id={id} className="ar-change-list" hidden={collapsible && !listed}>
          {files.slice(0, expanded ? undefined : 3).map((file) => (
            <FileRow key={file.path} file={file} open={() => open(file)} />
          ))}
          {extra > 0 && (
            <Button
              className="ar-change-more"
              aria-expanded={expanded}
              aria-controls={id}
              onClick={() => expand(!expanded)}
            >
              {expanded ? 'Collapse files' : 'Show ' + extra + ' more ' + (extra === 1 ? 'file' : 'files')}
              <motion.span animate={{ rotate: expanded ? 90 : 0 }} transition={transition}>
                <ChevronRight size={16} />
              </motion.span>
            </Button>
          )}
        </div>
      )}
    </motion.div>
  )
}
