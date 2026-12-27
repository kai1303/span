import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useChartMarks, motionTransition, type ChartContext } from './useChartMarks'
import type { ChartProps } from './types'
export { ChartExportWidth, type ChartContext } from './useChartMarks'

export function ChartFrame({
  label,
  description,
  height = 300,
  className = '',
  headers,
  rows,
  children,
}: ChartProps & {
  headers: readonly string[]
  rows: readonly (readonly (string | number)[])[]
  children: (context: ChartContext) => ReactNode
}) {
  const { ref, tipRef, width, id, hintId, tipId, tip, tipX, tipY, reduced, seen, mark, pinned, setHovered } =
    useChartMarks(height, rows)
  return (
    <figure className={`ar-chart ${className}`} aria-label={label}>
      {description && <figcaption className="ar-chart-description">{description}</figcaption>}
      <p id={hintId} className="ar-sr-only">
        Hover or focus to inspect. Click or press Enter to pin a value. Press Escape to clear.
      </p>
      <div className="ar-chart-canvas" ref={ref} onPointerLeave={() => setHovered(null)}>
        {rows.length ? (
          <motion.svg
            viewBox={`0 0 ${width} ${height}`}
            width="100%"
            height={height}
            style={{ width: '100%', height }}
            role="group"
            aria-labelledby={id}
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: seen || reduced ? 1 : 0 }}
            transition={motionTransition(reduced, 0.25)}
          >
            <title id={id}>{label}</title>
            {children({
              width,
              height,
              visible: seen || !!reduced,
              transition: motionTransition(reduced, 0.45),
              emphasized: (key) => tip?.id === key,
              mark,
            })}
          </motion.svg>
        ) : (
          <p className="ar-chart-empty" role="status">
            No data to display
          </p>
        )}
        <AnimatePresence>
          {tip && (
            <motion.div
              key="tooltip"
              ref={tipRef}
              id={tipId}
              className="ar-chart-tooltip"
              role="tooltip"
              style={{ x: tipX, y: tipY }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={motionTransition(reduced, 0.12)}
            >
              {tip.text}
              {pinned?.id === tip.id && <small>Selected · click again or press Esc to clear</small>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {rows.length > 0 && (
        <details className="ar-chart-data">
          <summary>
            View data <span>{rows.length} rows</span>
          </summary>
          <div className="ar-chart-table-scroll">
            <table>
              <caption>{label}</caption>
              <thead>
                <tr>
                  {headers.map((h, i) => (
                    <th key={i} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </figure>
  )
}
export function ChartLegend({ items }: { items: readonly { label: string; color: string }[] }) {
  return (
    <ul className="ar-chart-legend">
      {items.map((item, i) => (
        <li key={i}>
          <span style={{ background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  )
}
export function shortLabel(text: string, length = 16) {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text
}
