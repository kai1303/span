export type RadarSeries = {
  label: string
  values: (number | undefined)[]
  dashed?: boolean
  solid?: boolean
  color: string
}

export function seriesStyle(series: RadarSeries, emphasized?: string) {
  const focused = emphasized === series.label
  return {
    opacity: !emphasized || focused ? 1 : series.dashed ? 0.42 : 0.25,
    fillOpacity: focused ? 0.18 : 0.1,
    strokeWidth: (series.dashed ? 1.25 : 2) + (focused ? 0.8 : 0),
  }
}

// Draw the largest ring first, reserving the center for the innermost marker.
export function markerRadius(series: RadarSeries[], layer: number, axis: number, active: boolean) {
  const value = series[layer].values[axis]
  if (value === undefined || (series[layer].dashed && !active)) return 0
  const inside = series
    .slice(layer + 1)
    .filter((s) => s.values[axis] === value && (active || !s.dashed)).length
  return (active ? 4.2 : 2.6) + inside * (active ? 3.2 : 2.8)
}
