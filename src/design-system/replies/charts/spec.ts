export type AgentChartType =
  | 'bar'
  | 'line'
  | 'area'
  | 'scatter'
  | 'pie'
  | 'donut'
  | 'funnel'
  | 'segmented'
  | 'treemap'
  | 'waffle'
  | 'difference'
export type Row = Record<string, number | string | null>
export type AgentChartSpec = {
  version: 1
  chartType: AgentChartType
  meta: { title: string; description?: string; footer?: string }
  data: Row[]
  xKey: string
  nameKey?: string
  series: { dataKey: string; label: string }[]
  stacked?: boolean
  layout?: 'horizontal' | 'vertical'
  valuePrefix?: string
  valueSuffix?: string
}
export type AgentChartBlock = {
  id: string
  type: 'client_defined_widget'
  title: string
  data: { language: 'recharts-json'; widget_type: 'charts_widget_v2'; content: AgentChartSpec }
}
