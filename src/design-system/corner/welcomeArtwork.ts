// The Span bridge occupies the middle of the square icon. Draw at 2x in
// a 360-unit coordinate system centered on the mark, matching the CSS crop.
export const size = 360
export function surface() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * 2
  return canvas
}

async function prepareArtwork() {
  const icon = new Image()
  icon.src = '/span-1024.png'
  await icon.decode()
  const atlas = surface()
  const context = atlas.getContext('2d')
  if (!context) return

  context.filter = 'brightness(.82) contrast(1.2)'
  context.drawImage(icon, 0, 0, atlas.width, atlas.height)
  const image = context.getImageData(0, 0, atlas.width, atlas.height)
  const pixels = image.data
  // Convert the icon background to transparency so separated tiles have clean edges.
  for (let i = 0; i < pixels.length; i += 4) {
    const light = pixels[i]
    if (light < 8) pixels[i + 3] = 0
    else if (light < 75) {
      pixels[i + 3] = light * 3
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 85
    }
  }
  context.putImageData(image, 0, 0)
  function brightness(x: number, y: number) {
    return pixels[4 * (atlas.width * Math.floor(size + 2 * y) + Math.floor(size + 2 * x))] / 225
  }

  const cells = []
  for (let y = -60; y <= 70; y += 12) {
    for (let x = -156; x < 156; x += 12) {
      let count = 0
      for (let i = 0; i < 12; i += 2) {
        for (let j = 0; j < 12; j += 2) if (brightness(x + i, y + j) > 0.1) count++
      }
      if (count) cells.push({ x, y, full: count >= 35, variation: Math.random() })
    }
  }
  cells.sort((a, b) => a.y - b.y || b.x - a.x)

  const dust = []
  for (let y = -64; y < 64; y += 3) {
    for (let x = -152; x < 152; x += 3) {
      const light = brightness(x + 1, y + 1)
      if (light > 0.2)
        dust.push({
          x,
          y,
          light,
          lift: Math.random(),
          scale: Math.random(),
          angle: Math.random() * Math.PI * 2,
        })
    }
  }
  const fins = []
  for (let x = -156; x < 156; x += 8) {
    let top = 68,
      bottom = -68
    for (let y = -64; y < 65; y++) {
      if (brightness(x + 4, y) <= 0.18) continue
      top = Math.min(top, y)
      bottom = y
    }
    if (bottom > top) fins.push({ x, top, bottom })
  }
  return { atlas, cells, dust, fins, brightness }
}

// Decode and sample once for all welcome screens, only after the first hover.
export const artwork = prepareArtwork()
export type Artwork = NonNullable<Awaited<typeof artwork>>

export type Draw = (
  ctx: CanvasRenderingContext2D,
  art: Artwork,
  x: number,
  y: number,
  strength: number,
  phase: number,
) => void
export const clamp = (value: number) => Math.min(1, Math.max(0, value))
export const bell = (distance: number) => Math.exp(-distance * distance)

export function base(ctx: CanvasRenderingContext2D, art: Artwork, opacity: number) {
  ctx.globalAlpha = clamp(opacity)
  ctx.drawImage(art.atlas, -size / 2, -size / 2, size, size)
}

// Build each effect's geometry only when its first welcome screen is hovered.
export function onFirstUse(prepare: (art: Artwork) => Draw): Draw {
  let draw: Draw | undefined
  return (ctx, art, x, y, strength, phase) => {
    draw ??= prepare(art)
    draw(ctx, art, x, y, strength, phase)
  }
}
