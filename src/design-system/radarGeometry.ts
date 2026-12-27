export function radarPoint(index: number, count: number, radius: number) {
  const angle = (index * Math.PI * 2) / count
  return { x: 186 + Math.sin(angle) * radius, y: 134 - Math.cos(angle) * radius }
}

// Missing readings split the outline. Never close a gap through the origin.
export function radarShape(values: (number | undefined)[], max: number) {
  const count = values.length
  const points = values.map((value, i) =>
    value === undefined ? undefined : radarPoint(i, count, (104 * value) / max),
  )
  const complete = points.every((p) => p !== undefined)
  const path =
    points
      .map((point, i) => {
        if (!point) return ''
        const next = points[(i + 1) % count]
        if (complete) return (i ? 'L' : 'M') + point.x + ',' + point.y
        return next ? 'M' + point.x + ',' + point.y + 'L' + next.x + ',' + next.y : ''
      })
      .join('') + (complete ? 'Z' : '')
  return { points, complete, path }
}

// Stop inside the first score ring so moving through the center stays neutral.
export function radarSector(index: number, count: number, max = 5) {
  const inner = Math.min(14, 72 / max)
  const point = (side: number, radius: number) => {
    const { x, y } = radarPoint(index + side, count, radius)
    return x + ',' + y
  }
  return [
    'M' + point(-0.5, inner),
    'L' + point(-0.5, 118),
    'A118,118 0 0 1 ' + point(0.5, 118),
    'L' + point(0.5, inner),
    'A' + inner + ',' + inner + ' 0 0 0 ' + point(-0.5, inner),
    'Z',
  ].join('')
}

// Trace only shared edges. Matching endpoints from different series must never create a line.
export function sharedEdges(
  points: ReturnType<typeof radarShape>['points'],
  others: ReturnType<typeof radarShape>['points'][],
) {
  return points
    .map((point, i) => {
      const j = (i + 1) % points.length
      const next = points[j]
      if (!point || !next) return ''
      const matches = others.some(
        (other) =>
          other[i]?.x === point.x &&
          other[i]?.y === point.y &&
          other[j]?.x === next.x &&
          other[j]?.y === next.y,
      )
      return matches ? 'M' + point.x + ',' + point.y + 'L' + next.x + ',' + next.y : ''
    })
    .join('')
}
