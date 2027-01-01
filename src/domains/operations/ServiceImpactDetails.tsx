import { ChevronRight } from 'lucide-react'
import { Button } from '../../design-system'
import type { ServiceImpact } from '../workspace/incidentTrace'

type Props = { impact: ServiceImpact; pick: (id: string) => void }

export function ServiceImpactDetails({ impact, pick }: Props) {
  const { trace, reported, path, steps, signals } = impact
  const name = (id: string) => trace.labels.get(id) || 'Service'
  const upstream = path.slice(1).find((id) => id === trace.root || trace.signals.get(id)?.length)
  const symptom = upstream && (trace.signals.get(upstream)?.[0]?.text ?? trace.incident.title)
  return (
    <>
      <h3>{reported ? 'Reported impact' : 'Potential impact'}</h3>
      {reported ? (
        <div>{trace.incident.title}</div>
      ) : (
        <div>
          Requests through {name(path[1])} {trace.active ? 'may be' : 'may have been'} affected.
          {!signals.length && ' No direct evidence ties ' + name(path[0]) + ' to this incident.'}
        </div>
      )}
      {signals.map((row, i) => (
        <div key={i} className="infra-signal">
          <small>{row.source}</small>
          <span>{row.text}</span>
        </div>
      ))}
      {upstream && symptom && (
        <div className="infra-signal">
          <small>Upstream</small>
          <span>
            {name(upstream)} · {symptom}
          </span>
        </div>
      )}
      <h3>Dependency path</h3>
      <ol className="infra-impact-path" aria-label="Dependency path">
        {path.map((id, i) => {
          const edge = steps[i]
          const role =
            id === trace.resource && !trace.confirmed ? 'Cloud resource' : trace.descriptions.get(id)
          const content = (
            <>
              <i aria-hidden="true" style={{ background: trace.colors.get(id) }} />
              <span>{name(id)}</span>
              <small>{role}</small>
              {i > 0 && <ChevronRight />}
            </>
          )
          return (
            <li key={id}>
              {i === 0 ? (
                <div className="infra-path-stop">{content}</div>
              ) : (
                <Button className="infra-path-stop" variant="quiet" onClick={() => pick(id)}>
                  {content}
                </Button>
              )}
              {edge ? (
                <small>Depends on · {edge.sources.join(', ')}</small>
              ) : id === trace.suspect.id && trace.resource ? (
                <small>{trace.confirmed ? 'Deployed version' : 'Uses cloud resource'}</small>
              ) : null}
            </li>
          )
        })}
      </ol>
      {!trace.lead && <small>The root cause is unknown.</small>}
    </>
  )
}
