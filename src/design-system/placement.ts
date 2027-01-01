export type Point = { x: number; y: number }
export type Placement = 'start' | 'end' | 'tooltip' | 'tooltip-side' | 'tooltip-outside' | 'submenu' | Point
type Size = { width: number; height: number }

// All measurements are viewport-relative because popovers live in the browser's top layer.
export function positionLayer(
  placement: Placement,
  anchor: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right'>,
  panel: Size,
  viewport: Size,
): Point {
  const right = viewport.width - panel.width - 8
  const bottom = viewport.height - panel.height - 8
  const clamp = (value: number, limit: number) => Math.max(8, Math.min(value, limit))
  let x, y
  if (typeof placement === 'object') {
    x = placement.x
    y = placement.y
  } else if (placement === 'tooltip-outside') {
    // Prefer the outer margin of the chart, keeping the highlighted path visible.
    const before = anchor.left - panel.width - 10
    const after = anchor.right + 10
    if (before < 8 && after > right) return positionLayer('tooltip', anchor, panel, viewport)
    const leftHalf = anchor.left + anchor.right < viewport.width
    x = before >= 8 && (leftHalf || after > right) ? before : after
    y = (anchor.top + anchor.bottom - panel.height) / 2
  } else if (placement === 'tooltip-side') {
    x = anchor.right + 8
    if (x > right && anchor.left > viewport.width - anchor.right) x = anchor.left - panel.width - 8
    y = (anchor.top + anchor.bottom - panel.height) / 2
  } else if (placement === 'submenu') {
    x = anchor.right + 4
    if (x > right && anchor.left > viewport.width - anchor.right) x = anchor.left - panel.width - 4
    // The 36.5 px search field sits above the first 32 px option.
    y = anchor.top - 43
  } else {
    const hint = placement === 'tooltip'
    x = hint
      ? (anchor.left + anchor.right - panel.width) / 2
      : placement === 'end'
        ? anchor.right - panel.width
        : anchor.left
    const gap = hint ? 8 : 4
    const above = anchor.top - gap - panel.height
    y = anchor.bottom + gap
    if (y > bottom && (above >= 8 || anchor.top > viewport.height - anchor.bottom)) y = above
  }
  return { x: clamp(x, right), y: clamp(y, bottom) }
}
