import { type ReactElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { AnimatePresence } from 'motion/react'
import { ChartExportWidth } from './frame'

export const width = 800
// Render an independent, unselected plot. A clone of the live plot can have
// pinned tooltips, dimmed marks, or only the first frame of an animation.
export function snapshot(parent: HTMLElement, plot: ReactElement) {
  const host = document.createElement('div')
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;visibility:hidden;pointer-events:none;background:var(--pane);color:var(--text);font:14px Inter Variable,system-ui,sans-serif`
  host.inert = true
  parent.append(host)
  const root = createRoot(host)
  try {
    flushSync(() =>
      root.render(
        <ChartExportWidth.Provider value={width}>
          <AnimatePresence initial={false}>{plot}</AnimatePresence>
        </ChartExportWidth.Provider>,
      ),
    )
    const svg = host.querySelector<SVGSVGElement>('.ar-chart-canvas > svg')
    if (!svg) throw new Error('Chart has no plot')
    const height = svg.viewBox.baseVal.height
    const output = svg.cloneNode(true) as SVGSVGElement
    output.setAttribute('width', String(width))
    const nodes = output.querySelectorAll<SVGElement>('*')
    // Standalone SVG images don't inherit document styles or theme variables.
    svg.querySelectorAll<SVGElement>('*').forEach((node, i) => {
      const css = getComputedStyle(node)
      for (const property of [
        'fill',
        'stroke',
        'stroke-dasharray',
        'font-family',
        'font-size',
        'font-weight',
      ]) {
        nodes[i]!.style.setProperty(property, css.getPropertyValue(property))
      }
    })
    const legend = Array.from(host.querySelectorAll('.ar-chart-legend li'), (item) => ({
      label: item.textContent ?? '',
      color: getComputedStyle(item.querySelector('span')!).backgroundColor,
    }))
    const css = getComputedStyle(host)
    const background = css.backgroundColor,
      text = css.color,
      family = css.fontFamily
    host.style.color = 'var(--secondary)'
    return {
      svg: new XMLSerializer().serializeToString(output),
      height,
      legend,
      background,
      text,
      family,
      secondary: css.color,
    }
  } finally {
    root.unmount()
    host.remove()
  }
}
