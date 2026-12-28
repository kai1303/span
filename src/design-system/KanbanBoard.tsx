import { useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Panel } from './primitives'
import { useControlMotion } from './motion'
import './kanban-board.css'

type Item = { id: string; label: string; content: ReactNode }
type Column = { label: string; icon: ReactNode; items: Item[]; action?: ReactNode }
type Props = { label: string; columns: Column[]; onMove?: (id: string, to: number) => void; busy?: boolean }

export function KanbanBoard({ label, columns, onMove, busy }: Props) {
  const [drag, hold] = useState<{ id: string; from: number }>()
  const [target, over] = useState(-1)
  const { reveal } = useControlMotion()
  function clear() {
    hold(undefined)
    over(-1)
  }
  return (
    <Panel className="ds-board" aria-label={label} aria-busy={busy}>
      {columns.map(({ label, items, icon, action }, index) => {
        const accepts = onMove && drag && drag.from !== index && !busy
        return (
          <Panel
            key={label}
            aria-label={label}
            className="ds-lane"
            data-target={target === index}
            onDragOver={(event) => {
              if (accepts) {
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                over(index)
              }
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) over(-1)
            }}
            onDrop={(event) => {
              if (accepts) {
                event.preventDefault()
                onMove(drag.id, index)
              }
              clear()
            }}
          >
            <div className="ds-lane-head">
              {icon}
              <h2>{label}</h2>
              <small>{items.length}</small>
              {action}
            </div>
            {items.map((item) => (
              <div
                role="group"
                aria-label={item.label}
                key={item.id}
                className="ds-lane-item"
                data-dragging={drag?.id === item.id}
                draggable={!!onMove && !busy}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('application/x-span-board', 'move')
                  hold({ id: item.id, from: index })
                }}
                onDragEnd={clear}
              >
                <motion.div {...reveal}>{item.content}</motion.div>
              </div>
            ))}
            {!items.length && <small className="ds-lane-empty">{accepts ? 'Drop here' : 'No items'}</small>}
          </Panel>
        )
      })}
    </Panel>
  )
}
