import { motion } from 'motion/react'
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
type Bubbles = Props & {
  data: { label: string; x: number; y: number; size: number }[]
  xLabel: string
  yLabel: string
  sizeLabel: string
}
export function BubbleChart({ label, data, xLabel, yLabel, sizeLabel }: Bubbles) {
  const reveal = useChartReveal()
  if (!data.length) return blank
  return (
    <motion.div className="hm-chart" role="group" aria-label={label} {...reveal}>
      <ResponsiveContainer height={138} width="100%" minWidth={0}>
        <ScatterChart title={label} margin={{ left: 0, right: 18, top: 10, bottom: 0 }}>
          {grid}
          <XAxis
            {...axis}
            dataKey="x"
            type="number"
            name={xLabel}
            tickFormatter={format}
            tickCount={5}
            domain={[0, (max: number) => Math.max(1, max * 1.22)]}
          />
          <YAxis
            {...axis}
            dataKey="y"
            type="number"
            name={yLabel}
            width={48}
            tickFormatter={format}
            tickCount={4}
            domain={[0, (max: number) => Math.max(1, max * 1.28)]}
          />
          <ZAxis dataKey="size" type="number" name={sizeLabel} range={[120, 520]} />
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
          <Scatter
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
