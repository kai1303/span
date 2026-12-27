import { Box, Square, Minus, Plus, RotateCcw, X, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Switcher, Tooltip } from '../primitives'
import type { Projection } from '../home/isometric'
import './tools.css'

type Props = {
  label: string
  summary: string
  mode: Projection
  change: (mode: Projection) => void
  zoom: number
  scale: (factor: number) => void
  reset: () => void
  detail?: { prev?: () => void; next?: () => void; name: string }
}
export function ChartTools({ label, summary, mode, change, zoom, scale, reset, detail }: Props) {
  return (
    <div className="line chart-tools">
      <small className="clip" aria-live="polite" title={summary}>
        {summary}
      </small>
      <div className="line end chart-actions">
        {detail ? (
          <>
            <Button
              variant="quiet"
              aria-label={'Previous ' + detail.name}
              disabled={!detail.prev}
              onClick={detail.prev}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="quiet"
              aria-label={'Next ' + detail.name}
              disabled={!detail.next}
              onClick={detail.next}
            >
              <ChevronRight />
            </Button>
            <Tooltip
              variant="quiet"
              aria-label="Back to overview"
              hint="Back to overview (Esc)"
              onClick={reset}
            >
              <X />
            </Tooltip>
          </>
        ) : (
          mode === '3D' && (
            <>
              <Tooltip
                variant="quiet"
                aria-label="Zoom out"
                hint="Zoom out"
                disabled={zoom <= 1}
                onClick={() => scale(1 / 1.35)}
              >
                <Minus />
              </Tooltip>
              <Tooltip
                variant="quiet"
                aria-label="Zoom in"
                hint="Zoom in"
                disabled={zoom >= 3.5}
                onClick={() => scale(1.35)}
              >
                <Plus />
              </Tooltip>
              <Tooltip variant="quiet" aria-label="Reset camera" hint="Reset camera" onClick={reset}>
                <RotateCcw />
              </Tooltip>
            </>
          )
        )}
      </div>
      <Switcher
        label={label + ' view'}
        compact
        options={['2D', '3D'] as const}
        icon={(view) => (view === '3D' ? <Box aria-hidden /> : <Square aria-hidden />)}
        value={mode}
        onChange={change}
      />
    </div>
  )
}
