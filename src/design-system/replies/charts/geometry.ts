import { extent } from 'd3-array'

export function numericDomain(values: readonly number[], zero = false): [number, number] {
  const [low, high] = extent(values.filter(Number.isFinite))
  if (low === undefined || high === undefined) return [0, 1]
  let min = zero ? Math.min(0, low) : low
  let max = zero ? Math.max(0, high) : high
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1
    min -= zero && min === 0 ? 0 : pad
    max += pad
  }
  return [min, max]
}

// Largest remainder preserves exactly `cells` marks while respecting category shares.
export function waffleCounts(values: readonly number[], cells = 100): number[] {
  const positive = values.map((value) => (Number.isFinite(value) ? Math.max(0, value) : 0))
  const total = positive.reduce((sum, value) => sum + value, 0)
  if (!total) return positive.map(() => 0)
  const exact = positive.map((value) => (value / total) * cells)
  const counts = exact.map(Math.floor)
  const order = exact
    .map((value, index) => ({ index, remainder: value - counts[index]! }))
    .sort((a, b) => b.remainder - a.remainder)
  const remaining = cells - counts.reduce((sum, value) => sum + value, 0)
  for (let i = 0; i < remaining; i++) counts[order[i]!.index]!++
  return counts
}
