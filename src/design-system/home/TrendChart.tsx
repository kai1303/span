import { motion } from 'motion/react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Area3D } from '../spatial'
import { useId } from 'react'
import { useChartReveal } from '../ChartMotion'
import { blank, number, type Props } from './chartTheme'

type TrendProps = Props & {
  data: { date: string; value: number }[]
  guide?: { date: string; value: number }[]
  goal?: number
  compact?: boolean
  flat?: boolean
  bounds?: [number, number]
}
const axis = { tickLine: false, axisLine: false, tick: { fill: 'var(--muted)', fontSize: 11 } }
const day = (n: number) =>
  new Date(n).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

export function TrendChart(props: TrendProps) {
  const { compact, data, label, guide, goal, bounds, unit = '' } = props
  const flat = <FlatTrend {...props} />
  if (props.flat || compact || data.length < 2) return flat
  const series = [
    { id: 'actual', label: guide ? 'Actual' : label, color: 'var(--accent-icon)', points: coordinates(data) },
  ]
  if (guide?.length)
    series.push({ id: 'expected', label: 'Expected', color: 'var(--muted)', points: coordinates(guide) })
  return (
    <Area3D
      label={label}
      series={series}
      goal={goal}
      bounds={bounds}
      formatX={day}
      formatValue={(n) => number(n) + unit}
    >
      {flat}
    </Area3D>
  )
}
function coordinates(data: TrendProps['data']) {
  return data.map((p) => ({ x: Date.parse(p.date), y: p.value }))
}
function FlatTrend({ label, data, guide, goal, unit = '', compact, bounds }: TrendProps) {
  const id = useId()
  const reveal = useChartReveal()
  const points = data
    .map((p) => ({ ...p, x: Date.parse(p.date) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.value))
  if (!points.length) return blank
  const values = points.map((p) => p.value)
  if (goal != null) values.push(goal)
  const low = Math.min(...values),
    high = Math.max(...values)
  const pad = (high - low || Math.abs(low) || 1) * 0.2
  const range = high - low + 2 * pad
  const magnitude = 10 ** Math.floor(Math.log10(range / 3))
  const step = ([1, 2, 2.5, 5, 10].find((n) => n * magnitude >= range / 3) ?? 10) * magnitude
  const bottom = Math.floor((low - pad * 0.2) / step) * step
  const ticks = bounds
    ? undefined
    : Array.from({ length: Math.ceil((high + pad * 0.2 - bottom) / step) + 1 }, (_, i) =>
        Number((bottom + i * step).toPrecision(12)),
      )
  const domain = bounds ?? [bottom, ticks!.at(-1)!]
  const path = guide?.map((p) => ({ x: Date.parse(p.date), y: p.value })) ?? []
  const dates = [...new Set([...points.map((p) => p.x), ...path.map((p) => p.x)])].sort((a, b) => a - b)
  const one = dates.length === 1
  return (
    <motion.div className="hm-chart" role="group" aria-label={label} {...reveal}>
      <ResponsiveContainer height={compact ? 42 : 152} width="100%" minWidth={0}>
        <AreaChart
          data={points}
          title={label}
          accessibilityLayer={!compact}
          margin={
            compact ? { top: 5, bottom: 5, left: 5, right: 5 } : { left: 0, right: 18, top: 9, bottom: 0 }
          }
        >
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent-icon)" stopOpacity=".27" />
              <stop offset="100%" stopColor="var(--accent-icon)" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {!compact && <CartesianGrid vertical={false} stroke="var(--edge)" strokeDasharray="3 4" />}
          <XAxis
            {...axis}
            dataKey="x"
            type="number"
            hide={compact}
            tickFormatter={day}
            domain={
              one ? [points[0].x - 86400000, points[0].x + 86400000] : [dates[0], dates[dates.length - 1]]
            }
            ticks={dates}
            minTickGap={24}
            interval="preserveStartEnd"
            tickMargin={7}
          />
          <YAxis
            {...axis}
            hide={compact}
            width={guide ? 44 : 62}
            ticks={ticks}
            domain={domain}
            tickFormatter={(n) => number(n) + unit}
          />
          {path.slice(1).map((point, i) => (
            <ReferenceLine
              key={point.x}
              segment={[path[i], point]}
              stroke="var(--muted)"
              strokeWidth={1.5}
              strokeDasharray="5 4"
            />
          ))}
          {goal != null && <ReferenceLine y={goal} stroke="var(--positive)" strokeDasharray="5 4" />}
          <Tooltip
            labelFormatter={(n) => day(Number(n))}
            formatter={(v) => number(Number(v)) + unit}
            contentStyle={{
              background: 'var(--surface)',
              border: '1px solid var(--edge)',
              borderRadius: 8,
              fontSize: 12,
            }}
            isAnimationActive={false}
          />
          <Area
            dataKey="value"
            name={label}
            type="linear"
            stroke="var(--accent-icon)"
            strokeWidth={2}
            fill={'url(#' + id + ')'}
            dot={points.length < 15 ? { r: 3, fill: 'var(--pane)' } : false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </motion.div>
  )
}
