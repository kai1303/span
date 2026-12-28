import { useMemo } from 'react'
import { motion } from 'motion/react'
import { ArrowLeftRight, ChevronRight, Route, X, MessageSquare } from 'lucide-react'
import { Button, Field, Select, Switcher, Toggle, Tooltip } from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import { traceTargets, type Model, type Trace, type Result } from './knowledgeTrace'
import './knowledge-trace.css'

type Props = {
  askGraph?: (prompt: string) => void
  model: Model
  trace: Trace
  result: Result
  change: (t: Trace) => void
  close: () => void
  inspect: (id: string) => void
}

export function KnowledgeTrace({ askGraph, model, trace, result, change, close, inspect }: Props) {
  const { update } = useControlMotion()
  const options = useMemo(() => traceTargets(model), [model])
  const { from, to, steps, reached } = result
  const impact = trace.mode === 'Impact'
  const start = from?.id ?? ''
  const end = to?.id ?? ''
  const choose = (id: string) => change({ ...trace, to: id })
  const destinations = options.filter((o) => o.value !== start)
  const related = impact
    ? [...reached.values()]
    : [...reached.values()].filter((s) => s.depth === 2).slice(0, 5)
  function node(id: string) {
    const e = model.entries.get(id)!
    return (
      <Button className="kg-neighbor line" onClick={() => inspect(id)}>
        <span>
          <small>{e.type}</small>
          {e.label}
        </span>
        <ChevronRight className="end" />
      </Button>
    )
  }
  return (
    <motion.aside {...update} aria-label="Trace connections" className="kg-details kt">
      <div className="line">
        <Switcher
          fit
          label="Trace mode"
          options={['Path', 'Impact'] as const}
          value={trace.mode}
          onChange={(mode) => change({ ...trace, mode, to: undefined })}
        />
        {askGraph && result.links.size > 0 && (
          <Button
            variant="action"
            className="end"
            onClick={() =>
              askGraph(
                impact
                  ? 'Which work depends on this node? Separate direct and indirect impact, cite the dependency path and flag gaps.'
                  : 'Explain the selected path and cite each link. What does the evidence establish?',
              )
            }
          >
            <MessageSquare /> Ask agent
          </Button>
        )}
        <Tooltip
          className={askGraph && result.links.size ? '' : 'end'}
          variant="quiet"
          hint="Close trace"
          aria-label="Close trace"
          onClick={close}
        >
          <X />
        </Tooltip>
      </div>
      <div className="kt-endpoints">
        <Select
          label="Starting point"
          value={start}
          options={options}
          triggerLabel={from?.label}
          onChange={(from) => change({ ...trace, from, to: undefined })}
        />
        {!impact && (
          <>
            <Tooltip
              variant="quiet"
              hint="Swap endpoints"
              aria-label="Swap endpoints"
              disabled={!from || !to}
              onClick={() => change({ ...trace, from: end, to: start })}
            >
              <ArrowLeftRight />
            </Tooltip>
            <Select
              label="Destination"
              value={end}
              options={destinations}
              triggerLabel={to?.label}
              disabled={!from}
              onChange={choose}
            />
          </>
        )}
      </div>
      {!impact && (
        <Field className="line kt-people">
          Allow paths through people
          <Toggle
            className="end"
            checked={trace.people}
            onChange={(e) => change({ ...trace, people: e.target.checked })}
          />
        </Field>
      )}
      <div className="kg-detail-body" key={JSON.stringify(trace)}>
        {!from ? (
          <p role="status">
            {impact
              ? 'Select a node to see what depends on it, directly or indirectly.'
              : 'Pick two nodes on the graph or search by name above.'}
          </p>
        ) : to ? (
          <>
            {impact && (
              <Button variant="action" onClick={() => change({ ...trace, to: undefined })}>
                All dependents
              </Button>
            )}
            <p role="status">
              {!steps.length
                ? impact
                  ? 'No dependency path found.'
                  : 'No connection found.'
                : (impact ? 'Dependency path' : 'Shortest path') +
                  ' · ' +
                  steps.length +
                  (steps.length === 1 ? ' link' : ' links')}
            </p>
            {!!steps.length && (
              <div className="kt-path">
                {node(start)}
                {steps.map(({ id, label, link }) => (
                  <div key={id}>
                    <div className="kt-step">
                      <strong>{label}</strong>
                      {link.evidence.length
                        ? link.evidence.map((c) => (
                            <Button
                              variant="action"
                              className="kt-proof"
                              key={c.id}
                              onClick={() => inspect('evidence:' + c.id)}
                            >
                              {c.automatic ? 'Automatic' : 'Reviewed'} · {c.title}
                            </Button>
                          ))
                        : null}
                    </div>
                    {node(id)}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <p role="status">
              {impact
                ? reached.size +
                  ' dependent ' +
                  (reached.size === 1 ? 'record' : 'records') +
                  ' · Follows dependencies and blockers.'
                : 'Select a destination to trace a connection.'}
            </p>
            {!impact && !!related.length && <h3>Two links away</h3>}
            {related.map(({ id, depth }) => (
              <Button key={id} className="kg-neighbor line" onClick={() => choose(id)}>
                <Route />
                <span>
                  {model.entries.get(id)!.label}
                  <small>{depth === 1 ? 'Direct' : depth + ' links away'}</small>
                </span>
                <ChevronRight className="end" />
              </Button>
            ))}
          </>
        )}
      </div>
    </motion.aside>
  )
}
