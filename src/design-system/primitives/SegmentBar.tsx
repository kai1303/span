import { MotionButton } from './actions'
import { useControlMotion } from '../motion'
import './segment-bar.css'

type Segment = { label: string; value: number; onSelect: () => void; tone?: 'negative' | 'accent' }
type Props = { label: string; segments: readonly Segment[]; max?: number }
export function SegmentBar({ label, segments, max = 0 }: Props) {
  const { reduced, transition } = useControlMotion()
  const visible = segments.filter((s) => s.value > 0 && Number.isFinite(s.value))
  const total = Math.max(
    max,
    visible.reduce((sum, s) => sum + s.value, 0),
  )
  return (
    <div className="ds-segments" role="group" aria-label={label}>
      {visible.map((s) => (
        <MotionButton
          key={s.label}
          aria-label={s.label}
          data-tone={s.tone}
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1, width: (100 * s.value) / total + '%' }}
          transition={transition}
          onClick={s.onSelect}
        />
      ))}
    </div>
  )
}
