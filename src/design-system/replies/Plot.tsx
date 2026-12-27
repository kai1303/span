import type { AgentChartSpec } from './chart'
import {
  AreaChart,
  BarChart,
  DifferenceChart,
  FunnelChart,
  PieChart,
  SeriesBarChart,
  LineChart,
  ScatterChart,
  SegmentedBarChart,
  TreemapChart,
  WaffleChart,
} from './charts/index'
import { formatNumber } from './charts/types'
export function Plot({ chart }: { chart: AgentChartSpec }) {
  const { chartType, data, meta, xKey, nameKey, series } = chart
  const first = series[0]!
  const props = {
    label: meta.title,
    description: meta.description,
    formatValue: (value: number) =>
      (chart.valuePrefix ?? '') + formatNumber(value) + (chart.valueSuffix ?? ''),
  }
  if (chartType === 'line' || chartType === 'area') {
    const numeric = data.every((row) => typeof row[xKey] === 'number')
    const seriesData = series.map(({ dataKey, label }) => ({
      id: dataKey,
      label,
      points: data.map((row, i) => ({
        x: numeric ? Number(row[xKey]) : i,
        label: String(row[xKey]),
        y: row[dataKey] as number | null,
      })),
    }))
    const Trend = chartType === 'area' ? AreaChart : LineChart
    const formatX = numeric ? formatNumber : (x: number) => String(data[x]?.[xKey] ?? '')
    return <Trend {...props} series={seriesData} formatX={formatX} />
  }
  const values = data.map((row, i) => ({
    id: String(i),
    label: String(row[nameKey ?? xKey]),
    value: Number(row[first.dataKey]),
  }))
  switch (chartType) {
    case 'bar':
      if (series.length > 1) {
        return (
          <SeriesBarChart
            {...props}
            labels={series.map((s) => s.label)}
            groups={values.map(({ label }, i) => ({
              label,
              values: series.map((s) => Number(data[i]![s.dataKey])),
            }))}
            horizontal={chart.layout === 'vertical'}
            stacked={chart.stacked}
          />
        )
      }
      // Recharts layout describes the category axis. Vertical categories have horizontal bars.
      return <BarChart {...props} horizontal={chart.layout === 'vertical'} data={values} />
    case 'scatter':
      return (
        <ScatterChart
          {...props}
          xLabel={xKey}
          yLabel={first.label}
          data={values.map(({ id, label, value }, i) => ({
            id,
            label,
            x: Number(data[i]![xKey]),
            y: value,
          }))}
        />
      )
    case 'difference':
      return (
        <DifferenceChart
          {...props}
          data={values.map(({ id, label, value }, i) => ({
            id,
            label,
            before: value,
            after: Number(data[i]![series[1]!.dataKey]),
          }))}
        />
      )
    case 'treemap':
      return <TreemapChart {...props} data={values} />
    case 'waffle':
      return <WaffleChart {...props} data={values} />
    case 'funnel':
      return <FunnelChart {...props} data={values} />
    case 'pie':
    case 'donut':
      return <PieChart {...props} data={values} donut={chartType === 'donut'} />
    case 'segmented':
      return <SegmentedBarChart {...props} data={values} />
  }
}
