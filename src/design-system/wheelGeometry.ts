// Geometry is centered on the origin so every ring shares the same sector boundaries.
export function wheelPoint(index: number, count: number, radius: number) {
  const angle = (index * 2 * Math.PI) / count
  return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius }
}

export function wheelRadius(level: number) {
  return 51 + (level - 1) * 19
}

export function wheelArc(index: number, count: number, radius: number, gap = 0) {
  const inset = (gap * count) / (4 * Math.PI * radius)
  const start = wheelPoint(index - 0.5 + inset, count, radius)
  const end = wheelPoint(index + 0.5 - inset, count, radius)
  return 'M' + start.x + ',' + start.y + 'A' + radius + ',' + radius + ' 0 0 1 ' + end.x + ',' + end.y
}
