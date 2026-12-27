import type { AgentChartSpec, AgentChartBlock, Row } from './charts/spec.ts'
export type { AgentChartSpec, AgentChartBlock, AgentChartType } from './charts/spec.ts'
import { record, text } from './validation.ts'

function invalid(): never {
  throw new Error('Invalid chart')
}

function bounded(value: string) {
  if (value.length > 16000 || new TextEncoder().encode(value).length > 16000) invalid()
}

function field(value: unknown) {
  const key = text(value, 100)
  if (key in Object.prototype || key === 'prototype' || /[.\[\]]/.test(key)) invalid()
  return key
}

function numeric(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
}

// Infer only unambiguous columns. JSON object order can change on storage and across clients.
function only(keys: string[]) {
  return keys.length === 1 ? keys[0]! : invalid()
}

export function parseAgentChart(input: unknown, fallbackTitle = 'Chart'): AgentChartSpec {
  if (typeof input === 'string') {
    bounded(input)
    try {
      input = JSON.parse(input)
    } catch {
      invalid()
    }
  }
  const v = record(input, [
    'version',
    'chartType',
    'meta',
    'data',
    'xKey',
    'nameKey',
    'valueKey',
    'series',
    'layout',
    'stacked',
    'valuePrefix',
    'valueSuffix',
  ])
  if (v.version !== undefined && v.version !== 1) invalid()
  const kind = v.chartType
  if (
    kind !== 'bar' &&
    kind !== 'line' &&
    kind !== 'scatter' &&
    kind !== 'area' &&
    kind !== 'difference' &&
    kind !== 'pie' &&
    kind !== 'donut' &&
    kind !== 'funnel' &&
    kind !== 'segmented' &&
    kind !== 'treemap' &&
    kind !== 'waffle'
  )
    invalid()
  const trend = kind === 'line' || kind === 'area'
  const shares = ['pie', 'donut', 'funnel', 'segmented', 'treemap', 'waffle'].includes(kind)
  const limit = trend || kind === 'scatter' ? 100 : 24
  if (!Array.isArray(v.data) || !v.data.length || v.data.length > limit) invalid()
  const data = v.data.map((row): Row => {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length > 12) invalid()
    for (const [key, value] of Object.entries(row)) {
      field(key)
      if (value !== null && !numeric(value)) text(value, 200)
    }
    return row as Row
  })
  const first = data[0]!
  const nameKey = v.nameKey === undefined ? undefined : field(v.nameKey)
  const xKey =
    v.xKey !== undefined
      ? field(v.xKey)
      : kind === 'scatter'
        ? 'x'
        : (nameKey ?? only(Object.keys(first).filter((key) => typeof first[key] === 'string')))
  const labels = new Set<string>()
  for (const row of data) {
    const x = row[xKey]
    if (nameKey && !Object.hasOwn(row, nameKey)) invalid()
    if (nameKey && row[nameKey] === null) invalid()
    if (!Object.hasOwn(row, xKey) || (!numeric(x) && (kind === 'scatter' || typeof x !== 'string'))) invalid()
    if (kind !== 'scatter' && labels.has(String(x))) invalid()
    labels.add(String(x))
  }
  let series: AgentChartSpec['series']
  if (v.series !== undefined) {
    if (!Array.isArray(v.series) || !v.series.length || v.series.length > 6) invalid()
    series = v.series.map((item) => {
      const s = record(item, ['dataKey', 'label'])
      const dataKey = field(s.dataKey)
      return { dataKey, label: s.label === undefined ? dataKey : text(s.label, 100) }
    })
    if (v.valueKey !== undefined && v.valueKey !== series[0]!.dataKey) invalid()
  } else {
    const dataKey =
      v.valueKey !== undefined
        ? field(v.valueKey)
        : only(Object.keys(first).filter((key) => key !== xKey && key !== nameKey && numeric(first[key])))
    series = [{ dataKey, label: dataKey }]
  }
  if (!trend && kind !== 'bar' && series.length !== (kind === 'difference' ? 2 : 1)) invalid()
  if (new Set(series.map((s) => s.dataKey)).size !== series.length) invalid()
  for (const { dataKey } of series) {
    if (dataKey === xKey || dataKey === nameKey) invalid()
    let hasValue = false
    let previous = Infinity
    for (const row of data) {
      const y = row[dataKey]
      if (trend && y === null) continue
      if (!Object.hasOwn(row, dataKey) || !numeric(y) || (shares && y <= 0)) invalid()
      if (kind === 'funnel' && y > previous) invalid()
      previous = y
      hasValue = true
    }
    if (!hasValue) invalid()
  }
  const meta = v.meta === undefined ? {} : record(v.meta, ['title', 'description', 'footer'])
  const chart: AgentChartSpec = {
    version: 1,
    chartType: kind,
    data,
    xKey,
    series,
    meta: { title: meta.title === undefined ? fallbackTitle : text(meta.title, 200) },
  }
  if (meta.description !== undefined) chart.meta.description = text(meta.description, 1000)
  if (meta.footer !== undefined) chart.meta.footer = text(meta.footer, 500)
  if (nameKey) chart.nameKey = nameKey
  if (v.stacked !== undefined) {
    if (kind !== 'bar' || typeof v.stacked !== 'boolean') invalid()
    chart.stacked = v.stacked
  }
  if (v.layout !== undefined) {
    if (kind !== 'bar' || (v.layout !== 'horizontal' && v.layout !== 'vertical')) invalid()
    chart.layout = v.layout
  }
  for (const key of ['valuePrefix', 'valueSuffix'] as const) {
    if (v[key] !== undefined && v[key] !== '') chart[key] = text(v[key], 12)
  }
  bounded(JSON.stringify(chart))
  return chart
}

export function parseAgentChartBlock(input: unknown): AgentChartBlock {
  const v = record(input, ['id', 'type', 'title', 'data'])
  const data = record(v.data, ['language', 'widget_type', 'content'])
  if (
    v.type !== 'client_defined_widget' ||
    data.language !== 'recharts-json' ||
    (data.widget_type !== undefined && data.widget_type !== 'charts_widget_v2')
  )
    invalid()
  const content = parseAgentChart(data.content, v.title === undefined ? 'Chart' : text(v.title, 200))
  return {
    id: text(v.id, 128),
    title: content.meta.title,
    type: v.type,
    data: { language: data.language, widget_type: 'charts_widget_v2', content },
  }
}

export function parseChart(source: string) {
  try {
    return parseAgentChart(source)
  } catch {
    return
  }
}
