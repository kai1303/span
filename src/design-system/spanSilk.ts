const { sin, cos } = Math

// Paired cubic curves follow the edges of the front and rear folds.
// prettier-ignore
const folds = [
  [[[-150, 63], [-125, 7], [-99, -41], [-62, -41]], [[-110, 56], [-103, 15], [-81, -6], [-56, -6]]],
  [[[-62, -41], [-38, -41], [-16, -29], [15, -6]], [[-56, -6], [-42, -6], [-31, 1], [-16, 12]]],
  [[[15, -6], [71, -31], [98, -23], [150, 63]], [[-16, 12], [41, -24], [73, 3], [93, 63]]],
  [[[-150, 63], [-65, 65], [-8, -61], [49, -61]], [[-37, 63], [-14, 21], [21, -13], [55, -20]]],
  [[[49, -61], [83, -62], [101, -17], [123, 11]], [[55, -20], [93, -34], [109, -5], [123, 11]]],
] as const
export function drawSpanSilk(ctx: CanvasRenderingContext2D, x: number, strength: number, phase: number) {
  ctx.globalCompositeOperation = 'lighter'
  for (let thread = 0; thread < 19; thread++) {
    const fraction = thread / 18
    const center = x + 20 * sin(thread * 0.18 + phase * 2.4)
    const gradient = ctx.createLinearGradient(center - 116, 0, center + 116, 0)
    const bright = (thread % 5 === 0 ? 0.85 : 0.42) * (0.6 + 0.4 * cos(thread * 0.52 + phase * 3))
    gradient.addColorStop(0, '#37373b')
    gradient.addColorStop(0.48, '#bcbecb')
    gradient.addColorStop(0.56, '#fff')
    gradient.addColorStop(1, '#2e2f35')
    ctx.strokeStyle = gradient
    ctx.lineWidth = thread % 5 === 0 ? 1.05 : 0.57
    for (let i = 0; i < folds.length; i++) {
      const [a, b] = folds[i]
      const points = a.map(([X, Y], k) => {
        const u = X * (1 - fraction) + b[k][0] * fraction
        return [
          u,
          Y * (1 - fraction) +
            b[k][1] * fraction +
            (fraction - 0.5) * (12 + 12 * Math.exp(-(((u - x) / 80) ** 2))) * strength +
            sin(0.29 * thread + phase * 3 + u / 60) * strength * 3,
        ] as const
      })
      ctx.globalAlpha = strength * (bright + 0.14) * (i < 3 ? 0.57 : 1)
      ctx.beginPath()
      ctx.moveTo(...points[0])
      ctx.bezierCurveTo(...points[1], ...points[2], ...points[3])
      ctx.stroke()
    }
  }
}
