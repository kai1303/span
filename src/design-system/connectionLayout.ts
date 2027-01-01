// Coordinates are shared by the SVG paths and the interactive HTML nodes.
export const width = 752
export const viewHeight = 376
export type Side = 'left' | 'right' | 'via' | 'center'
type Step = { id: string; via?: { id: string; group?: string }; targets: readonly string[] }
type Input = { id: string; targets: readonly string[] }
type Point = { x: number; y: number }

export function connectionLayout(
  sources: readonly Input[],
  steps: readonly Step[],
  destinations: readonly { id: string }[],
  compact: boolean,
) {
  const outputs = destinations.filter((d) => steps.some((s) => s.targets.includes(d.id)))
  const direct = destinations.filter((d) => !outputs.includes(d))
  const staged = steps.length > 0
  const top = 52
  const band = Math.max(steps.length * 56, outputs.length * 36)
  const height = staged
    ? Math.max(176, sources.length * 34 + 54, band + 52 + direct.length * 36)
    : Math.max(176, Math.max(sources.length, destinations.length) * 34 + 36)
  const y = (px: number) => (px * viewHeight) / height
  const inset = compact ? 100 : 158
  const viaWidth = compact ? 82 : 110
  const stepWidth = compact ? 308 : 196
  const gap = compact ? 48 : 32
  const viaX = (width - stepWidth - gap) / 2
  const stepX = (width + viaWidth + gap) / 2
  function position(side: Side, index: number) {
    if (side === 'via' || side === 'center') {
      const via = side === 'via'
      const paired = !!steps[index].via
      return {
        x: via ? viaX : paired ? stepX : width / 2,
        y: y(top + (band - steps.length * 56) / 2 + index * 56),
        size: via ? viaWidth : paired ? stepWidth : width * 0.36,
      }
    }
    const right = side === 'right'
    const count = right ? destinations.length : sources.length
    const t = count < 2 ? 0 : (2 * index) / (count - 1) - 1
    if (!staged) {
      const offset = 182 + 104 * t * t * Math.min(1, (count - 1) / 5)
      const span = Math.min((height - 68) / 2, (count - 1) * 27)
      return { x: right ? width - offset : offset, y: y(height / 2 + t * span) }
    }
    if (!right) {
      const span = Math.min(height - 88, (count - 1) * 58)
      return { x: inset, y: y(44 + index * (span / Math.max(1, count - 1))) }
    }
    const output = outputs.indexOf(destinations[index])
    const row =
      output >= 0
        ? top + band / 2 - 28 + (output - (outputs.length - 1) / 2) * 36
        : band + 36 + ((direct.indexOf(destinations[index]) + 0.5) * (height - band - 52)) / direct.length
    return { x: width - inset, y: y(row) }
  }
  function path(start: Point, end: Point, routed: boolean, highlight: boolean) {
    const bend = (end.x - start.x) * (highlight ? 0.66 : 0.48)
    const move = 'M' + start.x + ' ' + start.y + ' C '
    if (routed) {
      return move + [start.x + bend, start.y, end.x - bend, end.y, end.x, end.y].join(' ')
    }
    // Route ordinary connections below the workflow rows, including reverse pulses.
    const mid = y((height + (staged ? band + 24 : 0)) / 2)
    const curve = (v: number) => v + (mid - v) * (highlight ? 0.34 : 0.52)
    const tail = [358, curve(start.y), 394, curve(end.y), end.x, end.y].join(' ')
    if (!staged || start.y >= y(band + 26)) return move + tail
    const lane = y(band + 36) + (start.y / y(band + 26)) * y(8)
    return (
      move +
      [inset + 30, start.y, inset + 12, lane, inset + 62, lane].join(' ') +
      ' C ' +
      [358, lane, 394, curve(end.y), end.x, end.y].join(' ')
    )
  }
  return { height, position, path }
}

// A route has its own input set even when several routes share a provider.
export function highlightedSteps(sources: readonly Input[], steps: readonly Step[], active?: string) {
  const group = active && steps.find((s) => s.via?.id === active)?.via?.group
  const source = sources.find((s) => s.id === active)
  return new Set(
    steps
      .filter(
        (step) =>
          active &&
          (step.id === active ||
            step.via?.id === active ||
            (group && step.via?.group === group) ||
            step.targets.includes(active) ||
            source?.targets.includes(step.id)),
      )
      .map((step) => step.id),
  )
}

// Persist positions in canvas units so resizing the viewport never edits the layout.
export type Coordinates = readonly [number, number]
export function placedNode([x, y]: Coordinates) {
  return { x: ((x + 71) * width) / 812, y: ((y + 31) * viewHeight) / 302, size: (142 * width) / 812 }
}
export function moveNode([x, y]: Coordinates, dx: number, dy: number): [number, number] {
  const move = (v: number, d: number, max: number) => Math.max(0, Math.min(max, v + Math.round(d)))
  return [move(x, dx, 670), move(y, dy, 240)]
}
