import { ArrowUpRight } from 'lucide-react'
import { Button } from '../primitives'
import type { Plot, Item } from './model'

type Props = { plot: Plot; selected?: Item; pick: (id: string) => void; highlight: (id: string) => void }
export function Readout({ plot, selected, pick, highlight }: Props) {
  if (selected)
    return (
      <div className="sp-readout" aria-live="polite">
        <div className="line">
          <i style={{ background: selected.color }} />
          <strong>{selected.label}</strong>
          <strong className="end">{selected.value}</strong>
          {selected.open && (
            <Button variant="quiet" onClick={(e) => selected.open?.(e.currentTarget)}>
              {selected.action ?? 'Open'} <ArrowUpRight />
            </Button>
          )}
        </div>
        {selected.note && <small>{selected.note}</small>}
        {!!selected.rows?.length && (
          <div className="sp-rows">
            {selected.rows.map((s, i) => (
              <small key={i}>{s}</small>
            ))}
          </div>
        )}
      </div>
    )
  return (
    <div className="sp-keys">
      {plot.keys.map((key, i) => (
        <Button
          key={i}
          disabled={!key.id}
          aria-pressed={key.active}
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch') highlight(key.id)
          }}
          onPointerLeave={() => highlight('')}
          onClick={() => {
            highlight('')
            if (key.select) key.select()
            else pick(key.id)
          }}
        >
          <i style={{ background: key.color }} />
          <span className="clip">{key.label}</span>
          {key.value && <small>{key.value}</small>}
        </Button>
      ))}
    </div>
  )
}
