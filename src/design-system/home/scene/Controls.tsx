import { ChartTools } from '../../spatial/ChartTools'
import type { Grid, Projection, Day } from '../isometric'
type Props = {
  grid: Grid
  selected?: Day
  describe: (index: number) => string
  shown: Day
  zoom: number
  scale: (factor: number) => void
  reset: () => void
  select: (day: string) => void
  switchView: (view: Projection) => void
}
export function Controls({ grid, selected, describe, shown, zoom, scale, reset, select, switchView }: Props) {
  const i = selected?.index ?? 0
  return (
    <ChartTools
      label="Heatmap"
      summary={describe(shown.index)}
      mode={grid.depth ? '3D' : '2D'}
      {...{ zoom, scale, reset }}
      change={(mode) => {
        reset()
        switchView(mode)
      }}
      detail={
        selected && {
          name: 'day',
          prev: i > 0 ? () => select(grid.days[i - 1].date) : undefined,
          next: i < grid.days.length - 1 ? () => select(grid.days[i + 1].date) : undefined,
        }
      }
    />
  )
}
