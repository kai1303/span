import { useId, useEffect } from 'react'
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from 'motion/react'
import { ChartFrame, shortLabel, type ChartContext } from './frame'
import { layoutTreemap, treemapProgress, type TreemapTile, type TreemapGroup } from './treemap'
import { formatNumber, type ChartProps, type TreemapDatum } from './types'

function tileLines(label: string, width: number, height: number) {
  const columns = Math.max(2, Math.floor((width - 20) / 6.5)),
    maxLines = Math.max(1, Math.min(3, Math.floor((height - 45) / 16)))
  const lines: string[] = []
  let current = ''
  for (const word of label.split(/\s+/)) {
    if (current && `${current} ${word}`.length > columns) {
      lines.push(current)
      current = word
    } else current = current ? `${current} ${word}` : word
  }
  if (current) lines.push(current)
  return lines
    .slice(0, maxLines)
    .map((line, i) => shortLabel(line + (i === maxLines - 1 && lines.length > maxLines ? '…' : ''), columns))
}
function TreemapChild({
  tile,
  progress,
  delay,
  expanded,
  mark,
  formatValue,
}: {
  tile: TreemapTile
  progress: MotionValue<number>
  delay: number
  expanded: boolean
  mark: ChartContext['mark']
  formatValue: (n: number) => string
}) {
  const id = useId()
  const amount = useTransform(progress, (p) => treemapProgress(p, delay))
  const x = useTransform(amount, (p) => tile.from.x + (tile.to.x - tile.from.x) * p),
    y = useTransform(amount, (p) => tile.from.y + (tile.to.y - tile.from.y) * p)
  const width = useTransform(amount, (p) => tile.from.width + (tile.to.width - tile.from.width) * p),
    height = useTransform(amount, (p) => tile.from.height + (tile.to.height - tile.from.height) * p)
  const labelOpacity = useTransform(amount, (p) => Math.max(0, (p - 0.45) / 0.55))
  const lines = tileLines(tile.label, tile.to.width, tile.to.height)
  return (
    <motion.g
      {...mark(tile.id, `${tile.label}: ${formatValue(tile.value)}`)}
      data-treemap-child={tile.id}
      aria-hidden={!expanded}
      tabIndex={expanded ? 0 : -1}
      style={{ pointerEvents: expanded ? 'auto' : 'none' }}
    >
      <motion.g style={{ x, y }}>
        <motion.rect
          width={width}
          height={height}
          rx={4}
          fill={tile.color}
          fillOpacity={0.16}
          stroke={tile.color}
          strokeOpacity={0.4}
        />
        <defs>
          <clipPath id={id}>
            <rect
              x={8}
              y={6}
              width={Math.max(0, tile.to.width - 16)}
              height={Math.max(0, tile.to.height - 12)}
            />
          </clipPath>
        </defs>
        <motion.g
          style={{ opacity: labelOpacity }}
          clipPath={`url(#${id})`}
          className="ar-chart-treemap-label"
        >
          {lines.map((line, i) => (
            <text key={i} x={10} y={22 + i * 16}>
              {line}
            </text>
          ))}
          {tile.to.height > 42 && (
            <text x={10} y={lines.length * 16 + 28} className="ar-chart-tick">
              {formatValue(tile.value)}
            </text>
          )}
        </motion.g>
      </motion.g>
    </motion.g>
  )
}
function TreemapParent({
  group,
  progress,
  delay,
  expanded,
  mark,
  formatValue,
}: {
  group: TreemapGroup
  progress: MotionValue<number>
  delay: number
  expanded: boolean
  mark: ChartContext['mark']
  formatValue: (n: number) => string
}) {
  const amount = useTransform(progress, (p) => treemapProgress(p, delay))
  const opacity = useTransform(amount, (p) => 1 - Math.min(1, p / 0.2))
  const { x, y, width, height } = group.bounds
  return (
    <motion.g
      {...mark(`group:${group.id}`, `${group.label}: ${formatValue(group.value)}`)}
      aria-hidden={expanded}
      tabIndex={expanded ? -1 : 0}
      style={{ pointerEvents: expanded ? 'none' : 'auto' }}
    >
      <motion.g style={{ opacity }}>
        <rect x={x} y={y} width={width} height={height} rx={4} fill="var(--pane)" />
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={4}
          fill={group.color}
          fillOpacity={0.16}
          stroke={group.color}
          strokeOpacity={0.4}
        />
        <text x={x + 10} y={y + 23} className="ar-chart-label">
          {shortLabel(group.label, Math.max(2, Math.floor((width - 20) / 7)))}
        </text>
        {height > 45 && (
          <text x={x + 10} y={y + 44} className="ar-chart-tick">
            {formatValue(group.value)}
          </text>
        )}
      </motion.g>
    </motion.g>
  )
}
export function TreemapChart({
  data,
  expanded = false,
  formatValue = formatNumber,
  ...props
}: ChartProps & { data: readonly TreemapDatum[]; expanded?: boolean }) {
  const progress = useMotionValue(expanded ? 1 : 0),
    reduced = useReducedMotion()
  useEffect(() => {
    const animation = animate(progress, expanded ? 1 : 0, {
      duration: reduced ? 0 : 0.9 * Math.abs((expanded ? 1 : 0) - progress.get()),
      ease: 'linear',
    })
    return () => animation.stop()
  }, [expanded, reduced, progress])
  const valid = data.filter((d) => Number.isFinite(d.value) && d.value > 0)
  const rows = valid.flatMap((d) =>
    expanded && d.children?.length
      ? d.children
          .filter((c) => Number.isFinite(c.value) && c.value > 0)
          .map((c) => [d.label, c.label, formatValue(c.value)])
      : [[d.label, d.label, formatValue(d.value)]],
  )
  return (
    <ChartFrame {...props} height={props.height ?? 320} headers={['Group', 'Category', 'Value']} rows={rows}>
      {({ width, height, visible, transition, mark }) => {
        const groups = layoutTreemap(valid, width, height)
        return (
          <motion.g initial={false} animate={{ opacity: visible ? 1 : 0 }} transition={transition}>
            {groups.map((group, i) => {
              const delay = (0.3 * i) / Math.max(1, groups.length - 1)
              return (
                <g key={group.id} data-treemap-group={group.id}>
                  {group.children.map((tile) => (
                    <TreemapChild
                      key={tile.id}
                      tile={tile}
                      progress={progress}
                      delay={delay}
                      expanded={expanded}
                      mark={mark}
                      formatValue={formatValue}
                    />
                  ))}
                  <TreemapParent
                    group={group}
                    progress={progress}
                    delay={delay}
                    expanded={expanded}
                    mark={mark}
                    formatValue={formatValue}
                  />
                </g>
              )
            })}
          </motion.g>
        )
      }}
    </ChartFrame>
  )
}
