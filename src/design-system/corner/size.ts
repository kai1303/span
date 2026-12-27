export type Size = { width: number; height: number }
export type Edge = 'top' | 'left' | 'corner'
export const initialSize = { width: 400, height: 600 }
export const minimum = { width: 320, height: 360 }

export function fit(size: Size, viewport: Size) {
  const right = viewport.width < 460 ? 8 : 32
  const width = Math.min(Math.max(minimum.width, size.width), viewport.width - right - 8)
  const height = Math.min(Math.max(minimum.height, size.height), viewport.height - 34 - 8)
  return { width: Math.max(0, width), height: Math.max(0, height) }
}

export function resize(size: Size, edge: Edge, dx: number, dy: number, viewport: Size) {
  return fit(
    {
      width: size.width - (edge === 'top' ? 0 : dx),
      height: size.height - (edge === 'left' ? 0 : dy),
    },
    viewport,
  )
}
