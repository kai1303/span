import { useInView } from 'motion/react'
import { memo, useMemo, useRef, useState } from 'react'
import {
  Bar,
  BarChart,
  ReferenceLine,
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Legend,
} from 'recharts'
import { barTotal, barPath, AnimatedBar, BarReadout, type BarData } from './BarParts'
import { color, number, blank, type Props, type Point } from './chartTheme'
const axis = {
  tickLine: false,
  axisLine: false,
  tick: { fill: 'var(--muted)', fontSize: 11 },
  tickMargin: 8,
}
const margin = { left: 0, right: 12, top: 10, bottom: 0 }
const grid = <CartesianGrid vertical={false} stroke="var(--edge)" strokeDasharray="3 4" />
export const StackedBarChart = memo(function StackedBarChart({
  label,
  data,
  series,
  unit = '',
  height = 225,
  integers = false,
  animateEntry = true,
  showValues = true,
  percent = false,
  summary,
  baseline,
  onSelect,
}: Props &
  BarData & {
    baseline?: number
    height?: number
    integers?: boolean
    animateEntry?: boolean
    showValues?: boolean
    percent?: boolean
    onSelect?: (index: number, key: string) => void
  }) {
  const chart = useRef<HTMLDivElement>(null)
  const inView = useInView(chart, { once: true })
  const [hidden, hide] = useState<string[]>([])
  const visible = series.filter((s) => !hidden.includes(s.key))
  function toggle(key: string) {
    hide(
      hidden.includes(key) ? hidden.filter((k) => k !== key) : visible.length === 1 ? [] : [...hidden, key],
    )
  }
  // A stable dataKey lets Motion resize existing segments instead of remounting on every render.
  const columns = useMemo(
    () =>
      data.map((row) => {
        // Keep the full denominator even when a series is hidden.
        const total = percent ? barTotal(row.values, series) : 0
        const values = series.map((s) => {
          const value = hidden.includes(s.key) ? 0 : (row.values[s.key] ?? 0)
          return percent ? (total ? (100 * value) / total : 0) : value
        })
        return { label: row.label, values }
      }),
    [data, series, hidden, percent],
  )
  if (!data.length || !series.length) return blank
  const peak = integers
    ? Math.max(
        1,
        Math.ceil(baseline ?? 0),
        ...columns.map((row) => row.values.reduce((sum, n) => sum + n, 0)),
      )
    : 0
  return (
    <div ref={chart} className="hm-chart" role="group" aria-label={label}>
      <ResponsiveContainer height={height} width="100%" minWidth={0}>
        <BarChart data={columns} margin={{ ...margin, right: series.length === 1 ? 24 : 12 }} title={label}>
          {grid}
          <XAxis {...axis} dataKey="label" minTickGap={16} hide={!showValues} />
          <YAxis
            {...axis}
            width={showValues ? (percent ? 48 : 38) : 0}
            tick={showValues ? axis.tick : false}
            domain={percent ? [0, 100] : undefined}
            allowDataOverflow={percent}
            ticks={percent ? [0, 25, 50, 75, 100] : undefined}
            allowDecimals={!integers}
            tickCount={integers ? Math.min(5, peak + 1) : 5}
            tickFormatter={(v) => number(v) + (percent ? '%' : unit)}
          />
          {baseline != null && (
            <ReferenceLine
              y={baseline}
              ifOverflow="extendDomain"
              stroke="var(--secondary)"
              strokeDasharray="5 4"
              strokeWidth={1.5}
            />
          )}
          <Legend
            content={
              <BarReadout
                showValues={showValues}
                percent={percent}
                summary={summary}
                data={data}
                series={series}
                hidden={hidden}
                unit={unit}
                toggle={toggle}
              />
            }
          />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={'values.' + i}
              name={s.label}
              unit={unit}
              stackId="total"
              cursor={onSelect ? 'pointer' : undefined}
              onClick={onSelect ? (_, index) => onSelect(index, s.key) : undefined}
              maxBarSize={30}
              shape={({ x, y, width, height, index, stackedBarStart, payload }) => {
                const target = barPath(x, y, width, height, visible.at(-1) === s)
                // Frequently refreshed charts should never restart from zero.
                return (
                  <AnimatedBar
                    key={payload.label}
                    label={payload.label}
                    index={index}
                    fill={s.color ?? color(i)}
                    base={animateEntry ? barPath(x, stackedBarStart, width, 0, false) : target}
                    target={target}
                    inView={!animateEntry || inView}
                  />
                )
              }}
              fill={s.color ?? color(i)}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
})

export const VerticalBarChart = memo(function VerticalBarChart({
  label,
  data,
  unit,
  color,
}: Props & { data: Point[]; color?: string }) {
  return (
    <StackedBarChart
      label={label}
      unit={unit}
      series={[{ key: 'value', label, color }]}
      data={data.map(({ label, value }) => ({ label, values: { value } }))}
    />
  )
})
