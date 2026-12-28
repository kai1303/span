import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronRight, ChevronsDownUp, ChevronsUpDown } from 'lucide-react'
import { Button, Collapse, Tooltip } from '../../design-system/primitives'
import './journey.css'

type Props = {
  name: 'Onboarding' | 'Offboarding'
  stages: { name: string; done: number; total: number; content: ReactNode }[]
  stage: number
  keepCurrentOpen?: boolean
}

export function PeopleJourney({ name, stages, stage, keepCurrentOpen }: Props) {
  const id = useId()
  const [expanded, setExpanded] = useState(() => (stage < stages.length ? [stage] : []))
  const list = useRef<HTMLOListElement>(null)
  const activeHeader = useRef<HTMLButtonElement>(null)
  const previous = useRef(stage)
  // Offboarding advances as checks are ticked. Keep keyboard focus out of the closing panel.
  useLayoutEffect(() => {
    if (previous.current === stage) return
    previous.current = stage
    if (list.current?.contains(document.activeElement)) activeHeader.current?.focus({ preventScroll: true })
    setExpanded(stage < stages.length ? [stage] : [])
  }, [stage, stages.length])
  const all = expanded.length === stages.length
  const hint = all ? 'Collapse all stages' : 'Expand all stages'
  return (
    <div className="ob-journey">
      <div className="line">
        <h3>{name} journey</h3>
        <Tooltip
          className="end"
          aria-label={hint}
          hint={hint}
          disabled={all && keepCurrentOpen}
          onClick={() => setExpanded(all ? [] : stages.map((_, i) => i))}
        >
          {all ? <ChevronsDownUp /> : <ChevronsUpDown />}
        </Tooltip>
      </div>
      <ol ref={list} aria-label={name + ' stages'}>
        {stages.map(({ name, done, total, content }, i) => {
          const current = i === stage
          const past = i < stage
          const open = expanded.includes(i)
          const panel = id + '-' + i
          return (
            <li key={name} data-stage={past ? 'past' : current ? 'current' : 'future'}>
              <span className="ob-marker" aria-hidden>
                {past && <Check />}
              </span>
              <Button
                ref={current ? activeHeader : undefined}
                className="ob-stage-toggle"
                aria-current={current ? 'step' : undefined}
                aria-controls={panel}
                aria-expanded={open}
                disabled={current && open && keepCurrentOpen}
                onClick={() => setExpanded(open ? expanded.filter((n) => n !== i) : [...expanded, i])}
              >
                <span>
                  {name}
                  {current && <small>Current</small>}
                </span>
                <small className="ob-count">{total ? done + '/' + total : 'No systems'}</small>
                <ChevronRight aria-hidden />
              </Button>
              <div id={panel}>
                <Collapse open={open} preserve>
                  <fieldset disabled={!open} className="ob-stage-body">
                    {content}
                  </fieldset>
                </Collapse>
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
