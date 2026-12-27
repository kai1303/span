import type { ReactElement } from 'react'
import { width, snapshot } from './snapshot'
const padding = 28
type Metadata = { title: string; description?: string; footer?: string }

function wrap(ctx: CanvasRenderingContext2D, label: string, max: number) {
  const result: string[] = []
  let line = ''
  for (const word of label.trim().split(/\s+/)) {
    const next = line ? line + ' ' + word : word
    if (ctx.measureText(next).width <= max) {
      line = next
      continue
    }
    if (line) result.push(line)
    line = ''
    for (const char of word) {
      if (ctx.measureText(line + char).width > max) {
        result.push(line)
        line = ''
      }
      line += char
    }
  }
  if (line) result.push(line)
  return result
}

export async function chartPng(parent: HTMLElement, plot: ReactElement, meta: Metadata) {
  const { svg, height, legend, background, text, family, secondary } = snapshot(parent, plot)
  const image = new Image()
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    image.src = url
    await image.decode()
  } finally {
    URL.revokeObjectURL(url)
  }
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  const lines: {
    label: string
    font: string
    color: string
    x: number
    y: number
    swatch?: string
  }[] = []
  let y = padding
  const paragraph = (label: string, size: number, color: string, bold = false) => {
    const font = `${bold ? 'bold ' : ''}${size}px ${family}`
    ctx.font = font
    for (const line of wrap(ctx, label, width)) {
      lines.push({ label: line, font, color, x: 0, y: y + size })
      y += size + 6
    }
  }
  paragraph(meta.title, 20, text, true)
  if (meta.description) paragraph(meta.description, 14, secondary)
  const plotY = y + 16
  y = plotY + height
  if (legend.length) {
    y += 16
    let x = 0
    ctx.font = `12px ${family}`
    for (const { label, color } of legend) {
      for (const [i, line] of wrap(ctx, label, width - 17).entries()) {
        const span = 17 + ctx.measureText(line).width
        if (i || (x && x + span > width)) {
          y += 20
          x = 0
        }
        lines.push({
          label: line,
          font: ctx.font,
          color: secondary,
          x: x + 17,
          y: y + 12,
          swatch: i ? undefined : color,
        })
        x += span + 16
      }
    }
    y += 20
  }
  if (meta.footer) {
    y += 12
    paragraph(meta.footer, 12, secondary)
  }
  const w = width + padding * 2,
    h = y + padding
  const scale = Math.min(2, 4096 / h, Math.sqrt(6000000 / (w * h)))
  canvas.width = Math.ceil(w * scale)
  canvas.height = Math.ceil(h * scale)
  ctx.fillStyle = background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(scale, scale)
  ctx.translate(padding, 0)
  ctx.drawImage(image, 0, plotY, width, height)
  for (const line of lines) {
    if (line.swatch) {
      ctx.fillStyle = line.swatch
      ctx.fillRect(line.x - 17, line.y - 9, 10, 10)
    }
    ctx.font = line.font
    ctx.fillStyle = line.color
    ctx.fillText(line.label, line.x, line.y, width - line.x)
  }
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed'))), 'image/png'),
  )
}

export function downloadPng(png: Blob, title: string) {
  const words = title.match(/[\p{L}\p{N}]+/gu) ?? []
  const name = Array.from(words.join('-')).slice(0, 60).join('').replace(/-$/, '')
  const link = document.createElement('a')
  link.download = `${name || 'chart'}.png`
  link.href = URL.createObjectURL(png)
  try {
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
}
