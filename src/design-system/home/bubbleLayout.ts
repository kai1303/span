type Datum = { x: number; y: number; size: number; label: string }
type Box = { left: number; top: number; width: number; height: number }

function intersects(a: Box, b: Box) {
  return (
    a.left < b.left + b.width + 4 &&
    a.left + a.width + 4 > b.left &&
    a.top < b.top + b.height + 4 &&
    a.top + a.height + 4 > b.top
  )
}

function tickStep(range: number, count: number) {
  const raw = Math.max(1, range / count)
  const unit = 10 ** Math.floor(Math.log10(raw))
  return [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10].find((n) => n * unit >= raw)! * unit
}

// Keep data coordinates exact, moving only the labels when models are close.
export function bubbleLayout(data: Datum[], width: number, percent: boolean, detailWidth = 0) {
  const compact = width < 500
  const left = compact ? 39 : 48,
    right = width - (compact ? 19 : 30),
    top = compact ? 44 : 54
  const bottom = top + (compact ? 246 : 202)
  const xCount = compact ? 3 : 5
  const xStep = tickStep(Math.max(...data.map((p) => p.x)) * 1.06, xCount)
  const yStep = percent
    ? Math.max(5, Math.ceil((100 - Math.min(...data.map((p) => p.y))) / 20) * 5)
    : tickStep(Math.max(...data.map((p) => p.y)), 4)
  const ceiling = percent ? 100 : 4 * yStep
  const size = Math.max(1, ...data.map((p) => p.size))
  const xTicks = Array.from({ length: xCount + 1 }, (_, i) => ({
    at: left + ((right - left) * i) / xCount,
    value: xStep * i,
  }))
  const yTicks = Array.from({ length: 5 }, (_, i) => ({
    at: top + ((bottom - top) * i) / 4,
    value: ceiling - i * yStep,
  }))
  const circles = data.map((p) => ({
    x: left + ((right - left) * p.x) / (xCount * xStep),
    y: top + ((bottom - top) * (ceiling - p.y)) / (4 * yStep),
    r: Math.max(6, Math.sqrt(p.size / size) * (compact ? 15 : 24)),
  }))
  const occupied: Box[] = circles.map(({ x, y, r }) => ({
    left: x - r,
    top: y - r,
    width: 2 * r,
    height: 2 * r,
  }))
  let extra = 0
  const points = circles.map(({ x, y, r }, i) => {
    const w = Math.min(
      right - left,
      Math.max(108, detailWidth, Math.min(202, data[i].label.length * 6.8 + 10)),
    )
    const h = 36
    const candidates: Box[] = []
    // Prefer side labels. On narrow plots the same search also finds space above or below.
    for (const side of [1, -1]) {
      for (const shift of [0, -25, 25, -50, 50, -75, 75, -100, 100]) {
        candidates.push({
          left: side === 1 ? x + r + 10 : x - r - 10 - w,
          top: y - h / 2 + shift,
          width: w,
          height: h,
        })
      }
      for (const shift of [0, -36, 36, -72, 72]) {
        candidates.push({
          left: x - w / 2 + shift,
          top: side === 1 ? y + r + 9 : y - r - 9 - h,
          width: w,
          height: h,
        })
      }
    }
    const distance = (b: Box) =>
      Math.hypot(
        Math.max(0, Math.abs(x - b.left - w / 2) - w / 2),
        Math.max(0, Math.abs(y - b.top - h / 2) - h / 2),
      )
    const fits = candidates
      .map((b) => ({
        ...b,
        left: Math.min(width - w, Math.max(left, b.left)),
        top: Math.min(bottom + 18 - h, Math.max(20, b.top)),
      }))
      .filter((b) => !occupied.some((o) => intersects(o, b)))
      .sort((a, b) => distance(a) - distance(b))
    const box = fits[0] ?? {
      left: Math.min(width - w, Math.max(left, x - w / 2)),
      top: bottom + 62 + extra++ * (h + 6),
      width: w,
      height: h,
    }
    occupied.push(box)
    const anchorX = Math.max(box.left, Math.min(x, box.left + w))
    const anchorY = Math.max(box.top, Math.min(y, box.top + h))
    return { x, y, r, box, anchorX, anchorY, leader: distance(box) > r + 13 }
  })
  return { points, left, right, top, bottom, height: bottom + 60 + extra * 42, xTicks, yTicks }
}

// Make room for precise values at the guides without shifting any data marks.
export function bubbleAxes(
  layout: ReturnType<typeof bubbleLayout>,
  point: Datum,
  index: number,
  width: number,
  percent: boolean,
) {
  const { x, y } = layout.points[index]
  const xValue = point.x.toLocaleString('en-US')
  const yValue = point.y.toLocaleString('en-US') + (percent ? '%' : '')
  const xWidth = Math.min(width, Math.ceil(xValue.length * 7) + 14)
  const yWidth = Math.max(36, Math.ceil(yValue.length * 6.6) + 10)
  const center = Math.max(xWidth / 2, Math.min(width - xWidth / 2, x))
  return { xValue, yValue, xWidth, yWidth, center, y }
}
