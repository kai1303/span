import { useCallback, useRef, useState, type ReactNode } from 'react'
import { PreviewedRecord } from '../recordPreview'
import type { RecordItem } from '../workspace'
import { RecordMenu } from './RecordMenu'
import { SelectionBar } from './SelectionBar'
import { rowOrder, selectRow, type Selection } from './selection'
import { RowEvents, type MenuTarget, type HoverTarget, type Preview } from './useRecordRows'
import { useRowShortcuts } from './useRowShortcuts'
import './interactions.css'

type Props = {
  children: ReactNode
  items: RecordItem[]
  open: (r: RecordItem) => void
  edit: (r: RecordItem) => void
  preview: Preview
  previewId?: string
  href: (r: RecordItem) => string
  save: (r: RecordItem) => Promise<void>
}

const empty: Selection = { ids: new Set() }

export function RecordInteractions({ children, items, open, edit, preview, previewId, href, save }: Props) {
  const [selection, pick] = useState(empty)
  const [target, menu] = useState<MenuTarget>()
  const [message, report] = useState('')
  const [busy, saving] = useState(false)
  const hovered = useRef<HoverTarget | null>(null)
  const dismiss = useCallback(() => menu(undefined), [])
  const selected = items.filter((r) => selection.ids.has(r.id))
  const clear = useCallback(() => {
    if (busy) return
    pick(empty)
    report('')
  }, [busy])

  useRowShortcuts({
    hovered,
    items,
    open,
    preview,
    clear,
    menuOpen: !!target,
    hasSelection: !!selection.ids.size || !!message,
  })

  async function update(rows: RecordItem[], patch: Partial<RecordItem>) {
    if (busy) return
    saving(true)
    let done = 0
    try {
      for (const row of rows) {
        report('Saving ' + (done + 1) + ' of ' + rows.length + '…')
        await save({ ...row, ...patch })
        done++
      }
      pick(empty)
      report('')
    } catch (error) {
      pick({ ids: new Set(rows.slice(done).map((row) => row.id)) })
      report(
        done + ' of ' + rows.length + ' saved. ' + (error instanceof Error ? error.message : 'Try again.'),
      )
    } finally {
      saving(false)
    }
  }
  async function copy(row: RecordItem) {
    try {
      await navigator.clipboard.writeText(new URL(href(row), location.href).href)
      report('Link copied')
    } catch {
      report('Could not copy the link.')
    }
  }
  return (
    <RowEvents.Provider
      value={{
        selected: selection.ids,
        open,
        preview,
        clear,
        menu: (next) => {
          if (!busy) menu(next)
        },
        hover: (row) => {
          hovered.current = row
        },
        select: (row, range) => {
          if (busy) return
          const order = rowOrder(row)
          const id = row.dataset.recordRow!
          report('')
          pick((previous) => selectRow(previous, id, order, range))
        },
      }}
    >
      <PreviewedRecord value={previewId}>{children}</PreviewedRecord>
      {target && (
        <RecordMenu
          target={target}
          dismiss={dismiss}
          action={(action) => {
            const { item } = target
            switch (action) {
              case 'open':
                clear()
                open(item)
                break
              case 'edit':
                edit(item)
                break
              case 'preview':
                clear()
                preview(item, target.review)
                break
              case 'copy':
                void copy(item)
                break
              case 'pin':
                void update([item], { pinned: !item.pinned })
                break
              default:
                void update([item], { status: action })
            }
          }}
        />
      )}
      <SelectionBar
        rows={selected}
        clear={clear}
        message={message}
        busy={busy}
        update={(patch) => void update(selected, patch)}
      />
    </RowEvents.Provider>
  )
}
