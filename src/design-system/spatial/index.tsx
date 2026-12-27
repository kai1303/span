import { DonutChart, StackedBarChart } from '../home/Charts'
import { LineChart } from '../replies/charts/Trend'
import '../replies/charts/charts.css'
import { SpatialChart, stageHeight, type PlotProps } from './Plot'
import { bars, ring, type BarInput, type RingInput } from './distribution'
import { area, type AreaInput } from './area'
import { network, type Vertex } from './network'
import { tree, type Allocation } from './tree'
import type { Link } from './model'

export function StackedBar3D(props: PlotProps & BarInput & { integers?: boolean }) {
  return (
    <SpatialChart {...props} plot={bars(props)}>
      {props.children ?? <StackedBarChart {...props} />}
    </SpatialChart>
  )
}
export function Donut3D(props: PlotProps & RingInput) {
  return (
    <SpatialChart {...props} plot={ring(props)}>
      <DonutChart {...props} />
    </SpatialChart>
  )
}
export function Area3D({ children, ...props }: PlotProps & AreaInput) {
  return (
    <SpatialChart {...props} plot={area(props)}>
      {children ?? (
        <LineChart
          label={props.label}
          series={props.series}
          // Reserve space for the flat renderer’s data disclosure.
          height={stageHeight(props.height) - 32}
          formatX={props.formatX}
          formatValue={props.formatValue}
        />
      )}
    </SpatialChart>
  )
}
export function Network3D({ nodes, edges, ...props }: PlotProps & { nodes: Vertex[]; edges: Link[] }) {
  return <SpatialChart {...props} plot={network(nodes, edges)} />
}
export function Treemap3D({ data, unit, ...props }: PlotProps & { data: Allocation[]; unit?: string }) {
  return <SpatialChart {...props} plot={tree(data, unit)} />
}
