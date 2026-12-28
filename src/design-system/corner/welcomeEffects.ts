import type { WelcomeEffect } from './useWelcomeEffect'
import { artwork, base, bell, clamp, size, surface, type Artwork, type Draw } from './welcomeArtwork'
import { accordion, constellation, magnetic } from './welcomePatterns'
import { mercury } from './welcomeMercury'

type Context = CanvasRenderingContext2D
const { min, sin, cos, hypot } = Math

function part(
  ctx: Context,
  art: Artwork,
  x: number,
  y: number,
  w: number,
  h: number,
  left: number,
  top: number,
  width: number,
  height: number,
  opacity: number,
) {
  ctx.globalAlpha = clamp(opacity)
  ctx.drawImage(art.atlas, size + x * 2, size + y * 2, w * 2, h * 2, left, top, width, height)
}

const relief: Draw = (ctx, art, x, y, strength) => {
  base(ctx, art, 0.07 - 0.04 * strength)
  ctx.globalCompositeOperation = 'source-over'
  for (const tile of art.cells) {
    const distance = hypot(tile.x + 6 - x, (tile.y + 6 - y) * 1.16)
    const rise = strength * bell(distance / 73),
      halo = strength * bell(distance / 115)
    const height = rise * (13 + tile.variation * 8)
    const left = tile.x + height * 0.48,
      top = tile.y - height,
      width = 12 - 1.35 * halo
    if (tile.full && rise > 0.04) {
      ctx.fillStyle = '#46464e'
      ctx.globalAlpha = min(1, rise * 2.8)
      ctx.beginPath()
      ctx.moveTo(left, top)
      ctx.lineTo(left, top + width)
      ctx.lineTo(tile.x, tile.y + 12)
      ctx.lineTo(tile.x, tile.y)
      ctx.fill()
      ctx.fillStyle = '#222228'
      ctx.globalAlpha = min(1, rise * 2.8)
      ctx.beginPath()
      ctx.moveTo(left, top + width)
      ctx.lineTo(left + width, top + width)
      ctx.lineTo(tile.x + 12, tile.y + 12)
      ctx.lineTo(tile.x, tile.y + 12)
      ctx.fill()
    }
    if (tile.full) {
      ctx.fillStyle = '#111114'
      ctx.globalAlpha = min(1, halo * 2.5)
      ctx.fillRect(left, top, width, width)
    }
    part(
      ctx,
      art,
      tile.x,
      tile.y,
      12,
      12,
      left,
      top,
      width,
      width,
      0.042 * strength + 0.155 * halo + rise * (0.32 + 0.34 * tile.variation),
    )
    if (tile.full && rise > 0.04) {
      ctx.globalAlpha = rise * 0.8
      ctx.fillStyle = '#fff'
      ctx.fillRect(left, top, width, 0.5)
    }
  }
}

// Paired cubic curves follow the edges of the front and rear folds.
// prettier-ignore
const folds = [
  [[[-150, 63], [-125, 7], [-99, -41], [-62, -41]], [[-110, 56], [-103, 15], [-81, -6], [-56, -6]]],
  [[[-62, -41], [-38, -41], [-16, -29], [15, -6]], [[-56, -6], [-42, -6], [-31, 1], [-16, 12]]],
  [[[15, -6], [71, -31], [98, -23], [150, 63]], [[-16, 12], [41, -24], [73, 3], [93, 63]]],
  [[[-150, 63], [-65, 65], [-8, -61], [49, -61]], [[-37, 63], [-14, 21], [21, -13], [55, -20]]],
  [[[49, -61], [83, -62], [101, -17], [123, 11]], [[55, -20], [93, -34], [109, -5], [123, 11]]],
] as const
const silk: Draw = (ctx, art, x, _y, strength, phase) => {
  base(ctx, art, 0.07 + 0.018 * strength)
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
            (fraction - 0.5) * (12 + 12 * bell((u - x) / 80)) * strength +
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

const drift: Draw = (ctx, art, x, y, strength, phase) => {
  base(ctx, art, 0.066)
  ctx.fillStyle = '#f1f3ff'
  for (const pixel of art.dust) {
    const u = (x - pixel.x) / 90
    const weight = bell((u - 0.36) * 1.32) * strength
    if (weight < 0.009) continue
    const lift = weight * (8 + pixel.lift ** 3 * 67)
    const dx = lift * (0.36 + 0.65 * sin(pixel.angle + phase * 1.3)) - 0.38 * lift
    const dy = -lift * (0.68 + 0.42 * cos(pixel.angle + phase)) + 0.14 * weight * (y - pixel.y)
    const size = 1.1 + pixel.scale * 1.7 - weight * pixel.lift * 0.8
    ctx.globalAlpha = clamp(weight * pixel.light * (0.13 + 0.75 * pixel.scale ** 2) * (1 - 0.25 * pixel.lift))
    ctx.fillRect(pixel.x + dx, pixel.y + dy, size, size)
    if (pixel.scale > 0.978 && weight > 0.42) {
      ctx.globalAlpha = weight * 0.34
      ctx.fillRect(pixel.x + dx - 2, pixel.y + dy + 0.65, 6, 0.55)
      ctx.fillRect(pixel.x + dx + 0.65, pixel.y + dy - 2, 0.55, 6)
    }
  }
}

const glass: Draw = (ctx, art, x, _y, strength) => {
  base(ctx, art, 0.07 - 0.05 * strength)
  for (const fin of art.fins) {
    const distance = (fin.x + 4 - x) / 68,
      weight = bell(distance) * strength
    const shift = sin(distance * 2.9 + 0.2) * weight * 30
    const center = fin.x + 4 + fin.x * 0.068 * strength
    const width = 8 - 1.45 * strength - 1.8 * weight
    const dy = shift - 6 * weight
    part(
      ctx,
      art,
      fin.x,
      -72,
      8,
      144,
      center - width / 2,
      -72 + dy,
      width,
      144,
      strength * 0.12 + weight * 0.28,
    )
    part(
      ctx,
      art,
      fin.x + 3,
      -72,
      1,
      144,
      center - width / 2,
      -72 + dy,
      0.9,
      144,
      strength * (0.28 + 0.56 * bell((distance + 0.4) * 2.1)),
    )
    part(ctx, art, fin.x + 6, -72, 1, 144, center + width / 2 - 0.8, -72 + dy, 0.6, 144, strength * 0.2)
    if (weight > 0.01) {
      const gradient = ctx.createLinearGradient(0, fin.top + dy, 0, fin.bottom + dy)
      gradient.addColorStop(0, '#ffffff')
      gradient.addColorStop(0.6, '#ffffff00')
      ctx.fillStyle = gradient
      ctx.globalAlpha = weight * 0.54
      ctx.fillRect(center - width / 2, fin.top + dy, width, 4)
    }
  }
}

function facetMesh() {
  const triangles = []
  for (let j = -5; j < 6; j++)
    for (let i = -10; i < 10; i++) {
      const x = i * 20 + (j & 1) * 10,
        y = j * 17
      if (x < -175 || x > 155 || y < -87 || y > 66) continue
      for (let flip = 0; flip < 2; flip++) {
        const pts = flip
          ? [
              [x, y],
              [x + 10, y + 17],
              [x - 10, y + 17],
            ]
          : [
              [x, y],
              [x + 20, y],
              [x + 10, y + 17],
            ]
        const mx = x + (flip ? 0 : 10),
          my = y + (flip ? 11.33 : 5.67)
        const p = new Path2D()
        pts.forEach(([u, v]) => p.lineTo(u, v))
        p.closePath()
        triangles.push({ path: p, mx, my, noise: Math.random(), direction: flip ? 1 : -1 })
      }
    }

  return triangles
}
const triangles = facetMesh()
const layer = surface()
const ink = layer.getContext('2d')
const facetsLight: Draw = (ctx, art, x, y, strength) => {
  if (!ink) return
  ink.setTransform(2, 0, 0, 2, 360, 360)
  ink.clearRect(-180, -180, 360, 360)
  ink.fillStyle = '#fafbff'
  ink.strokeStyle = '#ffffff'
  for (const triangle of triangles) {
    const d = hypot(triangle.mx - x, triangle.my - y)
    const weight = bell(d / 109)
    const sheen = bell(
      (triangle.mx - x + triangle.my * 0.57 + 53 * (triangle.noise - 0.5) + triangle.direction * 28) / 30,
    )
    ink.globalAlpha = clamp(0.04 + triangle.noise * 0.12 + weight * 0.23 * triangle.noise + sheen * 0.55)
    ink.fill(triangle.path)
    ink.globalAlpha = weight * 0.31
    ink.lineWidth = 0.38
    ink.stroke(triangle.path)
  }
  ink.globalAlpha = 1
  ink.globalCompositeOperation = 'destination-in'
  ink.drawImage(art.atlas, -180, -180, 360, 360)
  ink.globalCompositeOperation = 'source-over'
  base(ctx, art, 0.07)
  ctx.globalAlpha = strength
  ctx.drawImage(layer, -180, -180, 360, 360)
}

const front = new Path2D(
  'M-150 63 C-59 63 -8 -61 49 -61 C87 -61 113 -12 150 63 L93 63 C78 12 53 -1 18 -3 C-4 12 -21 34 -37 63 Z',
)
const seam = new Path2D(
  'M18 -3 C60 -35 101 -27 126 15 M-150 63 C-116 -12 -84 -69 -14 -24 M-110 56 Q-92 -20 -35 -3 M-96 -23 Q-72 -39 -35 -3',
)
const blueprint: Draw = (ctx, art, x, _y, strength) => {
  base(ctx, art, 0.07 + 0.066 * strength)
  ctx.lineWidth = 0.55
  ctx.strokeStyle = '#b1b7c5'
  ctx.globalAlpha = 0.23 * strength
  ctx.setLineDash([2, 4])
  for (const a of [-150, -37, 49, 93, 150]) {
    ctx.beginPath()
    ctx.moveTo(a, -86)
    ctx.lineTo(a, 86)
    ctx.stroke()
  }
  for (const b of [-61, -3, 63]) {
    ctx.beginPath()
    ctx.moveTo(-174, b)
    ctx.lineTo(174, b)
    ctx.stroke()
  }
  ctx.setLineDash([])
  const gradient = ctx.createLinearGradient(x - 100, 0, x + 100, 0)
  gradient.addColorStop(0, '#53565f')
  gradient.addColorStop(0.5, '#fff')
  gradient.addColorStop(1, '#53565f')
  ctx.globalAlpha = 0.94 * strength
  ctx.strokeStyle = gradient
  ctx.lineWidth = 1
  ctx.stroke(front)
  ctx.stroke(seam)
  const points = [
    [-150, 63],
    [-37, 63],
    [49, -61],
    [18, -3],
    [-14, -24],
    [93, 63],
    [150, 63],
  ]
  for (const [a, b] of points) {
    const weight = bell((a - x) / 55)
    ctx.globalAlpha = strength * (0.48 + weight * 0.52)
    ctx.fillStyle = '#e6e7f1'
    ctx.fillRect(a - 2, b - 2, 4, 4)
    ctx.fillStyle = '#101012'
    ctx.fillRect(a - 1, b - 1, 2, 2)
    ctx.globalAlpha = weight * strength * 0.43
    ctx.strokeStyle = '#efefff'
    ctx.lineWidth = 0.7
    ctx.beginPath()
    ctx.arc(a, b, 6 + weight * 4, 0, 2 * Math.PI)
    ctx.stroke()
  }
  ctx.globalAlpha = strength * 0.5
  ctx.fillStyle = '#e4e6ef'
  ctx.fillRect(x, -82, 0.7, 164)
}

const effects: Record<WelcomeEffect, Draw> = {
  relief,
  silk,
  drift,
  glass,
  facets: facetsLight,
  blueprint,
  mercury,
  magnetic,
  accordion,
  constellation,
}

export async function welcomeRenderer(canvas: HTMLCanvasElement, effect: WelcomeEffect) {
  const art = await artwork
  const ctx = canvas.getContext('2d')
  if (!ctx || !art) return
  const background = getComputedStyle(canvas).getPropertyValue('--cp-bg')
  // Use the same crop as .cp-welcome::before, including the compact height limit.
  const draw = effects[effect]
  let phase = 0,
    last = 0
  return (x: number, y: number, strength: number) => {
    ctx.resetTransform()
    if (strength < 0.001) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      return
    }
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (!width || !height) return
    const ratio = min(window.devicePixelRatio, 2)
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const scale = min(width * 0.9, height * 1.52, 580) / size
    const now = performance.now()
    phase += min((now - last) / 1000, 0.05)
    last = now
    ctx.save()
    ctx.fillStyle = background
    ctx.fillRect(0, 0, w, h)
    ctx.setTransform(scale * ratio, 0, 0, scale * ratio, w / 2, h / 2)
    ctx.globalCompositeOperation = 'screen'
    draw(ctx, art, x / scale, y / scale, clamp(strength), phase)
    ctx.restore()
  }
}
