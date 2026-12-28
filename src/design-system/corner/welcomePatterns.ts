import { base, bell, clamp, onFirstUse, size, surface } from './welcomeArtwork'

export const magnetic = onFirstUse(({ brightness }) => {
  const dots: { x: number; y: number; light: number }[] = []
  for (let row = -11; row <= 11; row++) {
    for (let col = -25; col <= 25; col++) {
      const x = col * 6.2 + (row & 1) * 3.1
      const y = row * 5.45
      const light = brightness(x, y)
      if (light > 0.24) dots.push({ x, y, light })
    }
  }
  return (ctx, art, x, y, strength, phase) => {
    base(ctx, art, 0.07 - 0.054 * strength)
    ctx.fillStyle = '#ebedfa'
    for (const dot of dots) {
      const dx = dot.x - x
      const dy = dot.y - y
      const distance = Math.hypot(dx, dy)
      const weight = bell(distance / 64)
      const scale = 1 + 0.5 * weight * strength
      const radius = 1.35 + weight * (1.5 + 0.6 * Math.sin(distance * 0.11 - phase * 3.3))
      ctx.globalAlpha = clamp(
        strength * dot.light * (0.18 + 0.66 * weight + 0.21 * bell((distance - 57) / 10)),
      )
      ctx.beginPath()
      ctx.arc(x + dx * scale, y + dy * scale, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
})

const tint = (v: number) => `rgb(${v} ${v} ${v * 1.04})`

export const accordion = onFirstUse(() => {
  const sheet = surface()
  const ink = sheet.getContext('2d')
  if (!ink) return (ctx, art) => base(ctx, art, 0.07)
  const skew = 0.53
  const width = 18
  return (ctx, art, x, y, strength, phase) => {
    base(ctx, art, 0.07 - 0.04 * strength)
    const cursor = x - y * skew
    // Paint alternating light and dark faces, then mask them with the icon.
    ink.clearRect(0, 0, sheet.width, sheet.height)
    ink.save()
    ink.setTransform(2, 0, -2 * skew, 2, size, size)
    for (let i = -14; i < 14; i++) {
      const left = i * width
      const gradient = ink.createLinearGradient(left, 0, left + width, 0)
      const weight = bell((left + width / 2 - cursor) / 88)
      const lit = i & 1
      const light = lit ? 67 + 158 * weight : 12 + 23 * weight
      gradient.addColorStop(0, tint(light))
      gradient.addColorStop(1, tint(light * (lit ? 0.48 : 0.24)))
      ink.fillStyle = gradient
      ink.fillRect(left, -110, width + 0.2, 220)
      if (lit) {
        ink.fillStyle = `rgba(255,255,255,${0.18 + 0.64 * weight})`
        ink.fillRect(left, -110, 0.7, 220)
      }
    }
    ink.restore()
    ink.globalCompositeOperation = 'destination-in'
    ink.drawImage(art.atlas, 0, 0)
    ink.globalCompositeOperation = 'source-over'

    // Adjacent panels share a displaced edge so the folds stay connected.
    const edge = (u: number) =>
      strength * bell((u - cursor) / 94) * (u / 17 + Math.sin(u / 32 + phase * 1.5) * 3)
    const lift = (u: number) => strength * bell((u - cursor) / 95) * Math.cos(u / 33 + phase * 1.5) * 11
    ctx.save()
    ctx.transform(1, 0, -skew, 1, 0, 0)
    for (let i = -14; i < 14; i++) {
      const u = i * width
      const gap = 0.074 * strength * bell((u + width / 2 - cursor) / 87)
      const scale = 1 + (edge(u + width) - edge(u)) / width - gap
      const slope = (lift(u + width) - lift(u)) / width
      ctx.save()
      ctx.transform(scale, slope, 0, 1, u + edge(u), lift(u))
      ctx.beginPath()
      ctx.rect(0, -96, width, 192)
      ctx.clip()
      ctx.transform(1, 0, skew, 1, -u, 0)
      ctx.globalAlpha = 0.88 * strength
      ctx.drawImage(sheet, -size / 2, -size / 2, size, size)
      ctx.restore()
    }
    ctx.restore()
  }
})

type Star = {
  u: number
  v: number
  x: number
  y: number
  weight: number
  radius: number
  phase: number
}
export const constellation = onFirstUse(({ brightness }) => {
  const stars: Star[] = []
  const links: { a: Star; b: Star; light: number }[] = []
  for (let i = 0; i < 3000; i++) {
    const u = Math.random() * 300 - 150
    const v = Math.random() * 126 - 63
    if (brightness(u, v) < 0.26 || stars.some((s) => (s.u - u) ** 2 + (s.v - v) ** 2 <= 76)) continue
    const star = { u, v, x: u, y: v, weight: 0, radius: Math.random(), phase: Math.random() }
    for (const other of stars) {
      const distance = Math.hypot(other.u - u, other.v - v)
      if (distance < 21) links.push({ a: star, b: other, light: 1 - (distance - 9) / 15 })
    }
    stars.push(star)
  }
  return (ctx, art, x, y, strength, phase) => {
    base(ctx, art, 0.07 - 0.035 * strength)
    for (const star of stars) {
      const dx = star.u - x
      const dy = star.v - y
      const weight = bell(Math.hypot(dx, dy) / 81)
      star.x = star.u + (dx * weight * 0.24 + Math.sin(phase + star.radius * 6) * 3) * strength
      star.y = star.v + (dy * weight * 0.24 + Math.cos(phase + star.phase * 6) * 3) * strength
      star.weight = 0.23 + 0.76 * weight
    }
    ctx.strokeStyle = '#d8def5'
    ctx.lineWidth = 0.62
    for (const { a, b, light } of links) {
      ctx.globalAlpha = strength * (0.17 + 0.49 * a.weight) * light
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    ctx.fillStyle = '#fafbff'
    for (const star of stars) {
      const { x, y, radius, weight } = star
      ctx.globalAlpha = clamp(strength * weight * (0.7 + radius))
      ctx.beginPath()
      ctx.arc(x, y, 0.42 + radius * 1.26, 0, 2 * Math.PI)
      ctx.fill()
      if (radius <= 0.9) continue
      const glow = strength * (0.64 + 0.35 * Math.cos(phase * 3 + star.u * 0.1)) * weight
      const r = 2 + glow * 5
      ctx.globalAlpha = glow
      ctx.beginPath()
      ctx.moveTo(x - r, y)
      ctx.lineTo(x - 0.75, y - 0.75)
      ctx.lineTo(x, y - r)
      ctx.lineTo(x + 0.75, y - 0.75)
      ctx.lineTo(x + r, y)
      ctx.lineTo(x + 0.75, y + 0.75)
      ctx.lineTo(x, y + r)
      ctx.lineTo(x - 0.75, y + 0.75)
      ctx.fill()
      ctx.globalAlpha = glow * 0.12
      ctx.beginPath()
      ctx.arc(x, y, r + 1, 0, 2 * Math.PI)
      ctx.fill()
    }
  }
})
