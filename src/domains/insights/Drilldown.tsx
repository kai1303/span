import { useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Button, Collapse, Panel, useControlMotion } from '../../design-system'
import { RecordList } from '../../collections/RecordList'
import { dateKey } from '../../design-system/dates'
import type { RecordItem } from '../../workspace'
import type { SummaryProps } from '../contracts'

export function useDrilldown(scope = '') {
  const [selection, pick] = useState('')
  const trigger = useRef<HTMLElement | SVGElement | null>(null)
  useLayoutEffect(() => pick(''), [scope])
  function select(id: string) {
    const active = document.activeElement
    if (id && (active instanceof HTMLElement || active instanceof SVGElement)) trigger.current = active
    pick(id)
  }
  function close() {
    pick('')
    trigger.current?.focus()
  }
  return { selection, select, close }
}

type Props = {
  view: SummaryProps
  title?: string
  rows: RecordItem[]
  close: () => void
  inline?: boolean
  countLabel?: string
  completionDetails?: boolean
  describe?: (row: RecordItem) => string | undefined
}

function completion(row: RecordItem) {
  if (row.status !== 'Completed') return
  const day = dateKey(new Date(row.completedAt || row.updated))
  const timing = row.completedAt && row.target ? (day <= row.target ? 'On time' : 'Late') : ''
  return [row.completedAt ? 'Completed ' + day : 'Last updated ' + day, timing, row.labels?.join(', ')]
    .filter(Boolean)
    .join(' · ')
}

export function Drilldown({
  view,
  title,
  rows,
  close,
  inline,
  countLabel,
  completionDetails,
  describe,
}: Props) {
  const { reveal } = useControlMotion()
  return (
    <Collapse className="ins-drill" open={!!title} resize>
      <Panel
        className={inline ? 'ins-section' : 'pane ins-panel'}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.defaultPrevented) {
            e.stopPropagation()
            close()
          }
        }}
      >
        <div className="line">
          <h2 className="clip">{title}</h2>
          {inline && <small>{countLabel ?? rows.length}</small>}
          <Button variant="quiet" className="end" onClick={close}>
            Close
          </Button>
        </div>
        <motion.div key={title} {...reveal}>
          {rows.length ? (
            <RecordList
              {...view}
              rows={rows}
              describe={(row) => describe?.(row) ?? (completionDetails ? completion(row) : undefined)}
            />
          ) : (
            <small>None in this period</small>
          )}
        </motion.div>
      </Panel>
    </Collapse>
  )
}
