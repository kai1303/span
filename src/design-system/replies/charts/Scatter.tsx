import { useId, useState } from 'react'
import { scaleLinear } from 'd3-scale'
import { motion } from 'motion/react'
import { Button } from '../../primitives'
import { ChartFrame, shortLabel } from './frame'
import { numericDomain } from './geometry'
import { formatNumber, type ChartProps, type ScatterPoint } from './types'

export type ScatterChartProps = ChartProps & {
  data: readonly ScatterPoint[]
  xLabel?: string
  yLabel?: string
  formatX?: (n: number) => string
  split?: { x: number; y: number; topLeft?: string; topRight?: string }
}
export function ScatterChart({
  data,
  xLabel = 'X',
  yLabel = 'Y',
  formatX = formatNumber,
  formatValue = formatNumber,
  split,
  ...props
}: ScatterChartProps) {
  const [zoom, setZoom] = useState<'left' | 'right' | null>(null)
  const clip = useId()
  const values = data.filter((d) => Number.isFinite(d.x) && Number.isFinite(d.y))
  const selected =
    zoom && split
      ? values.filter((d) => d.y >= split.y && (zoom === 'left' ? d.x < split.x : d.x >= split.x))
      : values
  const domainPoints = selected.length ? selected : values
  return (
    <div className="ar-chart-scatter">
      {split && (
        <div className="ar-chart-controls">
          {zoom ? (
            <Button variant="action" onClick={() => setZoom(null)}>
              Reset zoom
            </Button>
          ) : (
            <>
              <Button variant="quiet" onClick={() => setZoom('left')}>
                Zoom {split.topLeft ?? 'top left'}
              </Button>
              <Button variant="quiet" onClick={() => setZoom('right')}>
                Zoom {split.topRight ?? 'top right'}
              </Button>
            </>
          )}
        </div>
      )}
      <ChartFrame
        {...props}
        headers={['Point', xLabel, yLabel]}
        rows={values.map((d) => [d.label, formatX(d.x), formatValue(d.y)])}
      >
        {({ width, height, visible, transition, mark, emphasized }) => {
          const left = 52,
            right = width - 18,
            top = 30,
            bottom = height - 44
          const xd = numericDomain(domainPoints.map((d) => d.x)),
            yd = numericDomain(domainPoints.map((d) => d.y))
          const xp = (xd[1] - xd[0]) * 0.12,
            yp = (yd[1] - yd[0]) * 0.18
          const x = scaleLinear([xd[0] - xp, xd[1] + xp], [left, right]),
            y = scaleLinear([yd[0] - yp, yd[1] + yp], [bottom, top])
          return (
            <>
              <defs>
                <clipPath id={clip}>
                  <rect x={left} y={top} width={Math.max(0, right - left)} height={bottom - top} />
                </clipPath>
              </defs>
              {split && !zoom && (
                <g aria-hidden="true">
                  <rect
                    x={left}
                    y={top}
                    width={Math.max(0, Math.min(right, x(split.x)) - left)}
                    height={Math.max(0, Math.min(bottom, y(split.y)) - top)}
                    fill="color-mix(in srgb,var(--positive) 18%,transparent)"
                  />
                  <rect
                    x={Math.max(left, x(split.x))}
                    y={top}
                    width={Math.max(0, right - Math.max(left, x(split.x)))}
                    height={Math.max(0, Math.min(bottom, y(split.y)) - top)}
                    fill="color-mix(in srgb,var(--accent-icon) 18%,transparent)"
                  />
                  <text x={left} y={16} className="ar-chart-label">
                    {split.topLeft ?? ''}
                  </text>
                  <text x={right} y={16} textAnchor="end" className="ar-chart-label">
                    {split.topRight ?? ''}
                  </text>
                </g>
              )}
              {y.ticks(4).map((t) => (
                <g key={t} className="ar-chart-axis">
                  <line x1={left} x2={right} y1={y(t)} y2={y(t)} />
                  <text x={left - 8} y={y(t) + 4} textAnchor="end">
                    {formatValue(t)}
                  </text>
                </g>
              ))}
              {x.ticks(Math.max(2, Math.floor(width / 130))).map((t) => (
                <text key={t} className="ar-chart-tick" x={x(t)} y={bottom + 20} textAnchor="middle">
                  {formatX(t)}
                </text>
              ))}
              <text x={(left + right) / 2} y={height - 2} textAnchor="middle" className="ar-chart-label">
                {xLabel}
              </text>
              <text
                transform={`translate(12 ${(top + bottom) / 2}) rotate(-90)`}
                textAnchor="middle"
                className="ar-chart-label"
              >
                {yLabel}
              </text>
              <g clipPath={`url(#${clip})`}>
                {selected.map((d) => (
                  <motion.g
                    key={d.id}
                    {...mark(d.id, `${d.label}, ${xLabel}: ${formatX(d.x)}, ${yLabel}: ${formatValue(d.y)}`)}
                  >
                    <motion.circle
                      initial={false}
                      animate={{ cx: x(d.x), cy: y(d.y), r: visible ? (emphasized(d.id) ? 8 : 5) : 0 }}
                      fill={d.color ?? (split && d.x < split.x ? 'var(--positive)' : 'var(--accent-icon)')}
                      stroke="var(--pane)"
                      strokeWidth={1.5}
                      transition={transition}
                    />
                    {zoom && width > 480 && (
                      <text x={x(d.x)} y={y(d.y) - 12} textAnchor="middle" className="ar-chart-label">
                        {shortLabel(d.label, 24)}
                      </text>
                    )}
                  </motion.g>
                ))}
              </g>
            </>
          )
        }}
      </ChartFrame>
    </div>
  )
}
