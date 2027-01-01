import { useState } from 'react'
import { motion } from 'motion/react'
import { Button } from './primitives'
import { useControlMotion } from './motion'
import { ChartReadout, usePlotEntrance } from './ChartMotion'
import './dottedBars.css'

type Series = { key: string; label: string; color: string }
type Props = {
  label: string
  data: { label: string; detail?: string; values: Record<string, number> }[]
  series: Series[]
  renderSelection?: (index: number, key: string) => React.ReactNode
  renderSeriesSelection?: (key: string) => React.ReactNode
  onSelect?: (index: number, key: string) => void
}
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format
const exact = new Intl.NumberFormat('en-US').format
const Action = motion.create(Button)
type Cursor = { index: number; key: string }

/** Stacked columns with a shared scale. Filters hide series without dropping the totals from the key. */
export function DottedBars({ label, data, series, onSelect, renderSelection, renderSeriesSelection }: Props) {
  const { reduced, transition } = useControlMotion()
  const { ref, ready } = usePlotEntrance()
  const [hidden, setHidden] = useState<string[]>([])
  const [hover, point] = useState<Cursor | null>(null)
  const [focus, focusOn] = useState<Cursor | null>(null)
  const [pinned, pin] = useState<Cursor | null>(null)
  const cursor = hover ?? focus ?? pinned
  const highlight = cursor && !hidden.includes(cursor.key) ? cursor : null
  const visible = series.filter((s) => !hidden.includes(s.key))
  const current = cursor && data[cursor.index]
  const columnTotal = current ? Object.values(current.values).reduce((a, b) => a + b, 0) : 0
  const part = series.find((s) => s.key === cursor?.key)
  const totals = series.map((s) => data.reduce((a, b) => a + b.values[s.key], 0))
  const sums = data.map((d) => visible.reduce((a, s) => a + d.values[s.key], 0))
  const peak = Math.max(1, ...sums)
  const mid = Math.round(peak / 2)
  return (
    <div
      className="ds-dotbars"
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          point(null)
          focusOn(null)
          pin(null)
          setHidden([])
        }
      }}
    >
      <ChartReadout className="ds-dot-readout" active={!!part}>
        {current && part ? (
          <>
            {current.detail ?? current.label} · {part.label} <b>{exact(current.values[part.key])}</b>{' '}
            {columnTotal > 0 && (
              <>
                · {Math.round((1000 * current.values[part.key]) / columnTotal) / 10}% of {exact(columnTotal)}
              </>
            )}
          </>
        ) : part ? (
          <>
            {part.label} <b>{exact(totals[series.indexOf(part)])}</b>
          </>
        ) : (
          <>
            {label} <b>{compact(sums.reduce((a, b) => a + b, 0))}</b>
          </>
        )}
      </ChartReadout>
      <div ref={ref} className="ds-dotplot">
        <div className="ds-dot-scale" aria-hidden="true">
          <span>{compact(peak)}</span>
          {mid < peak && <span style={{ bottom: (mid / peak) * 100 + '%' }}>{compact(mid)}</span>}
          <span>0</span>
        </div>
        {data.map((d, i) => (
          <div className="ds-dot-col" key={d.label}>
            {series.map(({ key, color, label }) => {
              const count = d.values[key]
              if (!count) return null
              const off = hidden.includes(key)
              const lit = highlight?.key === key && (highlight.index < 0 || highlight.index === i)
              const value = (count / peak) * 100 + '%'
              return (
                <Action
                  key={key}
                  variant="quiet"
                  aria-label={label + ', ' + (d.detail ?? d.label) + ', ' + exact(count)}
                  className="ds-dot-segment"
                  disabled={off}
                  aria-hidden={off}
                  aria-pressed={renderSelection ? pinned?.index === i && pinned.key === key : undefined}
                  initial={reduced ? false : { height: '0%' }}
                  animate={{
                    height: off || !ready ? '0%' : value,
                    opacity: off ? 0 : !highlight || lit ? 1 : highlight.index === i ? 0.72 : 0.38,
                  }}
                  transition={{ ...transition, height: { duration: reduced ? 0 : 0.4, ease: 'easeOut' } }}
                  onPointerEnter={() => point({ index: i, key })}
                  onPointerLeave={() => point(null)}
                  onFocus={() => {
                    point(null)
                    focusOn({ index: i, key })
                  }}
                  onBlur={() => focusOn(null)}
                  onClick={() => {
                    point(null)
                    focusOn(null)
                    if (renderSelection)
                      pin(pinned?.index === i && pinned.key === key ? null : { index: i, key })
                    onSelect?.(i, key)
                  }}
                >
                  <span style={{ background: color }} />
                </Action>
              )
            })}
            <small data-lit={cursor?.index === i}>{d.label}</small>
          </div>
        ))}
      </div>
      <div className="ds-dot-key" data-pin={!!renderSeriesSelection}>
        {series.map(({ key, label, color }, i) => (
          <Action
            variant="quiet"
            key={key}
            aria-pressed={
              renderSeriesSelection ? pinned?.index === -1 && pinned.key === key : !hidden.includes(key)
            }
            aria-label={label + ', ' + exact(totals[i])}
            animate={{
              opacity:
                hidden.includes(key) || (renderSeriesSelection && highlight && highlight.key !== key)
                  ? 0.48
                  : 1,
            }}
            whileHover={{ opacity: 1 }}
            whileFocus={{ opacity: 1 }}
            transition={transition}
            onPointerEnter={() => point({ key, index: -1 })}
            onPointerLeave={() => point(null)}
            onFocus={() => {
              point(null)
              focusOn({ key, index: -1 })
            }}
            onBlur={() => focusOn(null)}
            onClick={() => {
              if (renderSeriesSelection) {
                point(null)
                focusOn(null)
                pin(pinned?.index === -1 && pinned.key === key ? null : { index: -1, key })
                return
              }
              pin(null)
              setHidden(
                hidden.includes(key)
                  ? hidden.filter((k) => k !== key)
                  : visible.length === 1
                    ? []
                    : [...hidden, key],
              )
            }}
          >
            <i style={{ background: color }} />
            {label}
            <b>{compact(totals[i])}</b>
          </Action>
        ))}
      </div>
      {pinned &&
        series.some((s) => s.key === pinned.key) &&
        (pinned.index === -1
          ? renderSeriesSelection?.(pinned.key)
          : data[pinned.index]?.values[pinned.key]
            ? renderSelection?.(pinned.index, pinned.key)
            : null)}
    </div>
  )
}
