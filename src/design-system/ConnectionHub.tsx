import { useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Tooltip } from './primitives'
import { useControlMotion } from './motion'
import './connection-hub.css'

type Point = {
  id: string
  label: string
  icon: ReactNode
  caption?: string
  hint?: string
  tone?: 'neutral' | 'positive' | 'warning'
  disabled?: boolean
}
export type HubProps = {
  label: string
  hub: Point
  nodes: readonly Point[]
  selected?: string
  onSelect: (id: string) => void
}

// Interactive HTML nodes and SVG anchors share a percentage grid. The center stays fixed as rows change.
export function ConnectionHub({ label, hub, nodes, selected, onSelect }: HubProps) {
  const [hover, point] = useState('')
  const { reveal, transition, reduced } = useControlMotion()
  const count = Math.ceil(nodes.length / 2)
  const height = Math.max(174, count * 62 + 30)
  const layout = nodes.map((node, i) => {
    const left = i < count
    const n = left ? count : nodes.length - count
    const slot = (left ? i : i - count) - (n - 1) / 2
    const y = height / 2 + slot * (n === 2 ? 82 : 62)
    const join = height / 2 + slot * Math.min(17, 46 / Math.max(1, n - 1))
    const x = left ? 310 : 690
    const path =
      'M' +
      x +
      ' ' +
      y +
      ' C' +
      (left ? 400 : 600) +
      ' ' +
      y +
      ' ' +
      (left ? 380 : 620) +
      ' ' +
      join +
      ' 500 ' +
      join
    return { node, left, y, path }
  })
  return (
    <motion.div role="group" aria-label={label} className="ds-hub" {...reveal}>
      <div style={{ height }} className="ds-hub-canvas">
        <svg
          viewBox={'0 0 1000 ' + height}
          preserveAspectRatio="none"
          aria-hidden="true"
          className="ds-hub-wires"
        >
          {layout.map(({ node, path }) => (
            <motion.path
              key={node.id}
              d={path}
              data-tone={node.tone}
              data-active={node.id === (hover || selected)}
              vectorEffect="non-scaling-stroke"
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={transition}
            />
          ))}
        </svg>
        <Tooltip
          hint={hub.hint}
          className="ds-hub-center"
          aria-label={hub.label}
          disabled={hub.disabled}
          onClick={() => onSelect(hub.id)}
        >
          {hub.icon}
        </Tooltip>
        {layout.map(({ node, left, y }) => (
          <Tooltip
            key={node.id}
            className="ds-hub-item"
            data-side={left ? 'left' : 'right'}
            data-tone={node.tone}
            style={{ top: y }}
            disabled={node.disabled}
            aria-pressed={selected === undefined ? undefined : node.id === selected}
            hint={node.hint ?? node.label}
            aria-label={node.hint ?? node.label}
            onFocus={() => point(node.id)}
            onBlur={() => point('')}
            onPointerEnter={() => point(node.id)}
            onPointerLeave={() => point('')}
            onClick={() => onSelect(node.id)}
          >
            {node.icon}
            <span>
              <span>{node.label}</span>
              {node.caption && <small>{node.caption}</small>}
            </span>
          </Tooltip>
        ))}
      </div>
    </motion.div>
  )
}
