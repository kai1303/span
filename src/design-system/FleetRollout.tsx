import { useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { motion } from 'motion/react'
import { Button } from './primitives'
import { useControlMotion } from './motion'
import { useChartReveal } from './ChartMotion'
import './fleetRollout.css'

type Item = { id: string; date: string; name: string; completed: number }
type Props = {
  label: string
  stages: string[]
  items: Item[]
  onInspect?: (item: Item) => void
  onGroup?: (stage: number, complete: boolean) => void
}

const size = 40

export function FleetRollout({ label, stages, items, onInspect, onGroup }: Props) {
  const reveal = useChartReveal()
  const { reduced } = useControlMotion()
  const [stage, choose] = useState(stages.length - 1)
  const [page, change] = useState(0)
  const [hover, point] = useState(-1)
  const [focus, setFocus] = useState(-1)
  const [cursor, move] = useState(0)
  const start = Math.min(page, Math.max(0, Math.ceil(items.length / size) - 1)) * size
  const visible = items.slice(start, start + size)
  const active = hover < 0 ? focus : hover
  const selected = visible[active]
  const counts = stages.map((_, i) => items.filter((item) => item.completed > i).length)
  const done = counts[stage]
  const status = (item: Item) => (item.completed > stage ? 'complete' : 'not completed')
  function paginate(index: number) {
    change(index)
    point(-1)
    move(0)
    setFocus(-1)
  }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, i: number) {
    const next = {
      ArrowLeft: i - 1,
      ArrowRight: i + 1,
      ArrowDown: i + 10,
      ArrowUp: i - 10,
      Home: 0,
      End: visible.length - 1,
    }
    if (event.key === 'Escape') {
      point(-1)
      setFocus(-1)
      return
    }
    if (!Object.hasOwn(next, event.key)) return
    event.preventDefault()
    const target = next[event.key as keyof typeof next]
    event.currentTarget
      .closest('.ds-fleet-rows')
      ?.querySelector<HTMLButtonElement>('[data-item="' + target + '"]')
      ?.focus()
  }
  if (!items.length) return null
  return (
    <motion.div className="ds-fleet" role="group" aria-label={label} {...reveal}>
      <div className="ds-fleet-steps">
        {stages.map((name, i) => (
          <Button
            key={name}
            variant="quiet"
            aria-pressed={stage === i}
            data-reached={stage >= i}
            onClick={() => choose(i)}
          >
            <i />
            <span>{name}</span>
            <small>{counts[i]}</small>
          </Button>
        ))}
      </div>
      <div className="ds-fleet-map">
        <div className="ds-fleet-hub" aria-hidden="true">
          <i />
          All {items.length}
        </div>
        <div className="ds-fleet-rows">
          {Array.from({ length: Math.ceil(visible.length / 10) }, (_, r) => {
            const line = visible.slice(10 * r, 10 * r + 10)
            const first = line[0].date,
              last = line[line.length - 1].date
            return (
              <div className="ds-fleet-rack" key={r}>
                <div>
                  <span>{first === last ? first : last + ' – ' + first}</span>
                  <span>
                    {line.filter((item) => item.completed > stage).length} of {line.length} complete
                  </span>
                </div>
                <div className="ds-fleet-units">
                  {line.map((item, c) => {
                    const i = r * 10 + c
                    const done = item.completed > stage
                    return (
                      <Button
                        key={item.id}
                        variant="quiet"
                        data-item={i}
                        data-lit={active === i}
                        tabIndex={Math.min(cursor, visible.length - 1) === i ? 0 : -1}
                        aria-label={
                          item.name + ' · ' + item.date + ' · ' + stages[stage] + ' ' + status(item)
                        }
                        onPointerEnter={() => point(i)}
                        onPointerLeave={() => point(-1)}
                        onFocus={() => {
                          move(i)
                          point(-1)
                          setFocus(i)
                        }}
                        onBlur={() => setFocus(-1)}
                        onKeyDown={(e) => navigate(e, i)}
                        onClick={() => onInspect?.(item)}
                      >
                        <motion.i
                          aria-hidden="true"
                          data-complete={done}
                          key={String(done)}
                          initial={reduced ? false : { opacity: 0, scaleY: 0.35 }}
                          whileInView={{ opacity: 1, scaleY: 1 }}
                          viewport={{ once: true }}
                          transition={{
                            duration: reduced ? 0 : 0.28,
                            delay: reduced ? 0 : c * 0.032 + r * 0.018,
                          }}
                        />
                      </Button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="ds-fleet-nav">
        <span role="status">
          {selected
            ? selected.name + ' · ' + stages[stage] + ' ' + status(selected)
            : 'Newest first · ' + (start + 1) + '–' + (start + visible.length) + ' of ' + items.length}
        </span>
        {items.length > size && (
          <>
            <Button
              variant="quiet"
              aria-label="Newer sessions"
              disabled={start === 0}
              onClick={() => paginate(start / size - 1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="quiet"
              aria-label="Older sessions"
              disabled={start + size >= items.length}
              onClick={() => paginate(start / size + 1)}
            >
              <ChevronRight />
            </Button>
          </>
        )}
      </div>
      <div className="ds-fleet-stats">
        <div>
          <span>{stages[stage]} rate</span>
          <strong>{Math.round((1000 * done) / items.length) / 10}%</strong>
        </div>
        {[true, false].map((ok) => {
          const n = ok ? done : items.length - done
          return (
            <Button
              key={String(ok)}
              variant="quiet"
              disabled={!n || !onGroup}
              onClick={() => onGroup?.(stage, ok)}
            >
              <span>{ok ? 'Completed' : 'Not completed'}</span>
              <strong>{n}</strong>
            </Button>
          )
        })}
      </div>
    </motion.div>
  )
}
