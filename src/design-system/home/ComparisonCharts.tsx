import { LabeledBubbles } from './LabeledBubbles'
import { motion } from 'motion/react'
import './markers.css'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
  ReferenceLine,
} from 'recharts'
import { useControlMotion } from '../motion'
import { useChartReveal } from '../ChartMotion'
import { blank, color, number, type Props } from './chartTheme'

const format = (n: number) => n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const axis = { tickLine: false, axisLine: false, tick: { fill: 'var(--muted)', fontSize: 11 }, tickMargin: 6 }
const tip = {
  background: 'var(--surface)',
  border: '1px solid var(--edge)',
  borderRadius: 8,
  fontSize: 12,
  color: 'var(--text)',
}
const grid = <CartesianGrid vertical={false} stroke="var(--edge)" strokeDasharray="3 4" />
type Comparison = Props & {
  onSelect?: (index: number) => void
  series: [string, string]
  data: { label: string; first: number; second?: number }[]
}
export function GroupedBars({ label, data, series, unit = '', onSelect }: Comparison) {
  const reveal = useChartReveal()
  if (!data.length) return blank
  return (
    <motion.div className="hm-chart" role="group" aria-label={label} {...reveal}>
      <ResponsiveContainer height={138} width="100%" minWidth={0}>
        <BarChart data={data} title={label} margin={{ left: 0, right: 12, top: 8, bottom: 0 }} barGap={5}>
          {grid}
          <XAxis
            {...axis}
            dataKey="label"
            tickFormatter={(s) => (s.length > 19 ? s.slice(0, 18) + '…' : s)}
          />
          <YAxis {...axis} width={48} tickFormatter={format} tickCount={4} />
          <Tooltip
            cursor={{ fill: 'var(--subtle)' }}
            formatter={(v) => number(Number(v)) + unit}
            contentStyle={tip}
            isAnimationActive={false}
          />
          <ReferenceLine y={0} stroke="var(--edge)" />
          {series.map((name, i) => (
            <Bar
              key={name}
              dataKey={i ? 'second' : 'first'}
              name={name}
              cursor={onSelect ? 'pointer' : undefined}
              onClick={onSelect ? (_, index) => onSelect(index) : undefined}
              maxBarSize={40}
              fill={color(i)}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </motion.div>
  )
}
export type Bubbles = Props & {
  directLabels?: boolean
  percent?: boolean
  data: { label: string; x: number; y: number; size: number }[]
  xLabel: string
  yLabel: string
  sizeLabel: string
  markers?: {
    text: string
    selected?: boolean
    choose: () => void
    color?: string
    detail?: string
    preview?: (active: boolean, source?: 'keyboard') => void
    description?: string
    lit?: boolean
  }[]
}
export function BubbleChart(props: Bubbles) {
  const { label, data, xLabel, yLabel, sizeLabel, markers } = props
  const reveal = useChartReveal()
  const { transition } = useControlMotion()
  if (!data.length) return blank
  if (props.directLabels && markers) return <LabeledBubbles {...props} />
  return (
    <motion.div className="hm-chart" role="group" aria-label={label} {...reveal}>
      <ResponsiveContainer height={markers ? 212 : 138} width="100%" minWidth={0}>
        <ScatterChart
          title={label}
          margin={
            markers ? { left: 0, right: 24, top: 30, bottom: 4 } : { left: 0, right: 18, top: 10, bottom: 0 }
          }
        >
          {grid}
          <XAxis
            {...axis}
            dataKey="x"
            allowDecimals={!markers}
            tickMargin={markers ? 20 : 6}
            label={
              markers
                ? {
                    value: xLabel,
                    position: 'insideBottomRight',
                    fill: 'var(--muted)',
                    fontSize: 11,
                    offset: 0,
                  }
                : undefined
            }
            type="number"
            height={markers ? 54 : undefined}
            name={xLabel}
            tickFormatter={format}
            tickCount={5}
            domain={[0, (max: number) => Math.max(1, markers ? Math.ceil(max * 1.2) : max * 1.22)]}
          />
          <YAxis
            {...axis}
            dataKey="y"
            allowDecimals={!markers}
            tickMargin={markers ? 20 : 6}
            label={
              markers
                ? {
                    value: yLabel,
                    position: 'insideTopLeft',
                    dy: -20,
                    fill: 'var(--muted)',
                    fontSize: 11,
                    offset: 0,
                  }
                : undefined
            }
            type="number"
            name={yLabel}
            width={markers ? 62 : 48}
            tickFormatter={format}
            tickCount={4}
            domain={[0, (max: number) => Math.max(1, markers ? Math.ceil(max * 1.25) : max * 1.28)]}
          />
          <ZAxis dataKey="size" type="number" name={sizeLabel} range={[120, 520]} />
          {!markers && (
            <Tooltip
              isAnimationActive={false}
              content={({ payload }) => {
                const row = payload?.[0]?.payload
                return row ? (
                  <div style={{ ...tip, padding: 9 }}>
                    {row.label}
                    <br />
                    {xLabel} {number(row.x)}
                    <br />
                    {yLabel} {number(row.y)}
                    {sizeLabel !== xLabel && (
                      <>
                        <br />
                        {sizeLabel} {number(row.size)}
                      </>
                    )}
                  </div>
                ) : null
              }}
            />
          )}
          <Scatter
            shape={
              markers
                ? ({ cx, cy, index }) => {
                    const marker = markers[index]
                    const point = data[index]
                    if (!marker || !point) return <g />
                    const radius = marker.preview ? 11 : 16
                    return (
                      <g
                        role="button"
                        tabIndex={0}
                        className="hm-chart-marker"
                        style={{ cursor: 'pointer' }}
                        aria-label={
                          marker.description ??
                          point.label + ', ' + xLabel + ' ' + point.x + ', ' + yLabel + ' ' + point.y
                        }
                        aria-pressed={!!marker.selected}
                        onPointerEnter={() => marker.preview?.(true)}
                        onPointerLeave={() => marker.preview?.(false)}
                        onFocus={() => marker.preview?.(true)}
                        onBlur={() => marker.preview?.(false)}
                        onClick={marker.choose}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            marker.choose()
                          }
                        }}
                      >
                        <circle cx={cx} cy={cy} r={radius} fill="var(--surface)" />
                        <motion.circle
                          cx={cx}
                          cy={cy}
                          initial={false}
                          animate={{
                            r: marker.lit ? radius + 3 : radius,
                            fillOpacity: marker.selected ? 0.7 : marker.lit ? 0.42 : 0.19,
                          }}
                          transition={transition}
                          stroke={marker.color ?? 'var(--accent-icon)'}
                          fill={marker.color ?? 'var(--accent-icon)'}
                        />
                        <text x={cx} y={cy} dy="0.35em" textAnchor="middle" fontSize={11} fill="var(--text)">
                          {marker.text}
                        </text>
                      </g>
                    )
                  }
                : undefined
            }
            data={data}
            fill={color(1)}
            stroke={color(1)}
            fillOpacity={0.52}
            isAnimationActive={false}
          />
        </ScatterChart>
      </ResponsiveContainer>
    </motion.div>
  )
}
