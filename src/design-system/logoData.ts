import type { IconifyIcon } from '@iconify/types'

// Isolate each bundled logo's gradient IDs without fetching from an icon CDN.
export function logo({ width = 16, height = 16, body }: IconifyIcon, color?: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${color ? body.replaceAll('currentColor', color) : body}</svg>`
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}
