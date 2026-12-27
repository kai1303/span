import type { Plot } from './model.ts'

// A short, labelled scale keeps small changes visible even for rates close to 100%.
export function areaScale(
  values: number[],
  format: (v: number) => string,
  bounds?: [number, number],
  goal?: number,
) {
  let low = bounds?.[0] ?? values[0],
    high = bounds?.[1] ?? values[0]
  for (const v of values) {
    low = Math.min(low, v)
    high = Math.max(high, v)
  }
  if (goal != null) {
    low = Math.min(low, goal)
    high = Math.max(high, goal)
  }
  if (low === high) {
    low = Math.min(0, low)
    high = Math.max(0, high) || 1
  }
  const rough = (high - low) / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 2.5, 5, 10].find((n) => n * power >= rough) ?? 10) * power
  if (!bounds) {
    low = Math.floor(low / step) * step
    high = Math.ceil(high / step) * step
  }
  const y = (v: number) => ((v - low) * 3.45) / (high - low)
  const base = y(Math.min(high, Math.max(0, low)))
  const lines: NonNullable<Plot['lines']> = []
  const count = bounds ? 4 : Math.round((high - low) / step)
  for (let i = 0; i <= count; i++) {
    const v = low + ((high - low) * i) / count
    const level = y(v)
    const target = goal != null && Math.abs(level - y(goal)) < 0.001
    lines.push({
      points: [
        [0, level, 0],
        [10, level, 0],
      ],
      label: format(v),
      dashed: level !== base || target,
      color: target ? 'var(--warning)' : undefined,
    })
  }
  if (goal != null && !lines.some((l) => l.color)) {
    lines.push({
      points: [
        [0, y(goal), 0],
        [10, y(goal), 0],
      ],
      dashed: true,
      color: 'var(--warning)',
    })
  }
  return { y, base, lines }
}
