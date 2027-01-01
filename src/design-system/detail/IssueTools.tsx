import { type ReactNode, Suspense, useRef, useState } from 'react'
import { LoadingIndicator, Button, Input, Popover, Tooltip } from '../primitives'
import { useControlMotion } from '../motion'
import { TaskIcon } from '../TaskIcon'
import { TaskAttachments, readTaskFiles } from '../TaskAttachments'
import { EmojiList } from '../ProjectIcon'
import type { RecordItem } from '../../workspace'
import { IssueIcon } from './IssueIcon'
import './issue-tools.css'

type Files = NonNullable<RecordItem['attachments']>
export function AttachButton({
  files,
  change,
  reading,
}: {
  files?: Files
  change: (files: Files) => void
  reading?: (busy: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const { interactive } = useControlMotion()
  async function pick(list: File[]) {
    if (!list.length || busy) return
    wait(true)
    reading?.(true)
    fail('')
    try {
      const added = await readTaskFiles(list, files ?? [])
      if (input.current) change([...(files ?? []), ...added])
    } catch (error) {
      fail((error as Error).message)
    } finally {
      wait(false)
      reading?.(false)
    }
  }
  return (
    <>
      <Tooltip
        {...interactive}
        className="it-icon"
        aria-label="Attach images, files, or videos"
        hint="Attach images, files, or videos"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        <TaskIcon name="attach" />
      </Tooltip>
      <Input
        hidden
        multiple
        ref={input}
        type="file"
        onChange={(e) => {
          void pick(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      {busy && <small role="status">Attaching…</small>}
      {error && (
        <Tooltip role="alert" className="it-fail" hint="Dismiss" onClick={() => fail('')}>
          {error}
        </Tooltip>
      )}
    </>
  )
}

function Emojis({ select }: { select: (v: string) => void }) {
  const [q, filter] = useState('')
  return (
    <>
      <Input
        aria-label="Search emojis"
        placeholder="Search emojis…"
        value={q}
        onChange={(e) => filter(e.target.value)}
      />
      <div className="it-grid">
        <Suspense fallback={<LoadingIndicator block label="Loading emojis" />}>
          <EmojiList q={q.trim().toLowerCase()} select={(v) => select(v.slice(6))} />
        </Suspense>
      </div>
    </>
  )
}
export function ReactButton({
  values = [],
  change,
}: {
  values?: string[]
  change: (values: string[]) => void
}) {
  const toggle = (emoji: string) =>
    change(values.includes(emoji) ? values.filter((v) => v !== emoji) : [...values, emoji])
  return (
    <>
      {values.map((v) => (
        <Button key={v} variant="pill" aria-label={'Remove reaction ' + v} onClick={() => toggle(v)}>
          {v} 1
        </Button>
      ))}
      <Popover
        label="Add reaction"
        className="it-icon"
        surface="it-emojis"
        disabled={values.length >= 50}
        trigger={<IssueIcon name="reaction" />}
      >
        {(close) => (
          <Emojis
            select={(v) => {
              toggle(v)
              close()
            }}
          />
        )}
      </Popover>
    </>
  )
}
export type Discussion = { data: Partial<RecordItem>; update: (patch: Partial<RecordItem>) => void }
export function IssueTools({ data, update, children }: Discussion & { children?: ReactNode }) {
  return (
    <>
      <TaskAttachments
        files={data.attachments}
        remove={(i) => update({ attachments: data.attachments?.filter((_, j) => i !== j) })}
      />
      <div className="it-tools">
        <ReactButton values={data.reactions} change={(reactions) => update({ reactions })} />
        <AttachButton files={data.attachments} change={(attachments) => update({ attachments })} />
        {children}
      </div>
    </>
  )
}
