export type ChartDatum = { id: string; label: string; value: number; color?: string }
export type ChartPoint = { x: number; y: number | null; label?: string }
export type ChartSeries = { id: string; label: string; points: readonly ChartPoint[]; color?: string }
export type ScatterPoint = { id: string; label: string; x: number; y: number; color?: string }
export type DifferenceDatum = { id: string; label: string; before: number; after: number; group?: string }
export type TreemapDatum = ChartDatum & { children?: readonly ChartDatum[] }
export type ChartProps = {
  label: string
  description?: string
  height?: number
  className?: string
  formatValue?: (value: number) => string
}
export const chartPalette = [
  'var(--accent-icon)',
  '#77b4eb',
  'var(--positive)',
  'var(--warning)',
  'var(--negative)',
  'var(--secondary)',
] as const
export const formatNumber = (value: number) =>
  new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value)
