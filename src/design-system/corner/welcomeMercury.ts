import { base, onFirstUse, size, surface, type Artwork } from './welcomeArtwork'

// Only shade the bridge, excluding the transparent margins of the 2x icon.
const width = 624
const height = 272
const stride = size * 2
const left = (stride - width) / 2
const top = (stride - height) / 2

// Blend two blur radii to round the outer edges while keeping the folds visible.
function heightMap(atlas: HTMLCanvasElement) {
  const canvas = surface()
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  const heights = new Float32Array(stride * stride)
  const start = (top - 12) * stride
  const end = (top + height + 12) * stride
  function addField(radius: number, weight: number) {
    if (!ctx) return
    ctx.clearRect(0, 0, stride, stride)
    ctx.filter = `blur(${radius}px)`
    ctx.drawImage(atlas, 0, 0)
    const pixels = ctx.getImageData(0, 0, stride, stride).data
    for (let i = start; i < end; i++) {
      heights[i] += (weight * pixels[4 * i] * pixels[4 * i + 3]) / (225 * 255)
    }
  }
  addField(23, 0.81)
  addField(6, 0.19)

  // Smooth the 8-bit steps before taking slopes, so highlights move continuously.
  const temp = new Float32Array(heights.length)
  for (const step of [1, stride, 1, stride]) {
    for (let i = start; i < end; i++) {
      temp[i] =
        (6 * heights[i] +
          4 * (heights[i - step] + heights[i + step]) +
          heights[i - 2 * step] +
          heights[i + 2 * step]) /
        16
    }
    heights.set(temp)
  }
  return heights
}

const shine = (distance: number) => 1 / (1 + distance * distance)

export const mercury = onFirstUse((art: Artwork) => {
  const chrome = document.createElement('canvas')
  chrome.width = width
  chrome.height = height
  const ctx = chrome.getContext('2d')
  const heights = heightMap(art.atlas)
  const source = art.atlas.getContext('2d')?.getImageData(left, top, width, height)
  if (!ctx || !heights || !source) return (target, mark) => base(target, mark, 0.07)

  // Cache the reflection axes. Only the light source changes with the pointer.
  const buffer = source.data
  const positions = new Uint32Array(width * height)
  const reflections = new Float32Array(width * height * 4)
  let count = 0
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const pixel = row * width + col
      if (!buffer[pixel * 4 + 3]) continue
      const index = (row + top) * stride + col + left
      const dx = (heights[index + 4] - heights[index - 4]) * 4.65
      const dy = (heights[index + 4 * stride] - heights[index - 4 * stride]) * 4.65
      const z = 1 / Math.hypot(1, dx, dy)
      const rx = 2 * dx * z * z
      const ry = 2 * dy * z * z
      const slot = 4 * count
      reflections[slot] = 0.48 * rx + 0.79 * ry
      reflections[slot + 1] = 0.34 * ry - 0.9 * rx
      reflections[slot + 2] = 0.045 + 0.12 * (1 - z)
      reflections[slot + 3] = (245 * buffer[pixel * 4]) / 225
      positions[count++] = pixel
    }
  }

  const horizontal = new Float32Array(width)
  const vertical = new Float32Array(height)
  return (target, mark, x, y, strength, phase) => {
    base(target, mark, 0.07 * (1 - strength))
    for (let i = 0; i < width; i++) horizontal[i] = 0.13 * Math.sin((i - width / 2) / 76 + phase * 1.18)
    for (let j = 0; j < height; j++) vertical[j] = 0.08 * Math.cos((j - height / 2) / 62 + phase)
    for (let i = 0; i < count; i++) {
      const pixel = positions[i]
      const col = pixel % width
      const row = Math.floor(pixel / width)
      const u = ((col - width / 2) / 2 - x) / 103
      const v = ((row - height / 2) / 2 - y) / 104
      const light = 1 / (1 + u * u + v * v)
      const slot = 4 * i
      const a = reflections[slot] + 0.41 * u + 0.19 * v + horizontal[col]
      const b = reflections[slot + 1] - 0.61 * u + vertical[row]
      const sheen =
        0.77 * shine((a - 0.2) * 10) + 0.35 * shine((a + 0.24) * 28) + 0.36 * shine((b + 0.17) * 7)
      const value = reflections[slot + 3] * (reflections[slot + 2] + (0.24 + 0.67 * light) * sheen)
      buffer[4 * pixel] = value * 0.974
      buffer[4 * pixel + 1] = value * 0.99
      buffer[4 * pixel + 2] = value * 1.035
    }
    ctx.putImageData(source, 0, 0)
    target.globalAlpha = 0.92 * strength
    target.drawImage(chrome, -width / 4, -height / 4, width / 2, height / 2)
  }
})
