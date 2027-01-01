import { ArrowUpRight } from 'lucide-react'
import { Button, Panel } from '../../../design-system'
import type { modelImpact } from './modelImpact'
import type { Architecture, Relation } from './understanding'

export function ModelImpact({
  result,
  graph,
  choose,
  inspect,
}: {
  result: ReturnType<typeof modelImpact>
  graph: Architecture
  choose: (id: string) => void
  inspect: (link: Relation) => void
}) {
  if (!result.rows.length)
    return (
      <p>
        No saved model fields reference {graph.nodes[result.root].name}. Unmapped dependencies may still
        exist.
      </p>
    )
  function section(title: string, rows: typeof result.rows) {
    if (!rows.length) return null
    return (
      <Panel aria-label={title} className="cg-section">
        <h3>
          {title} <small>{rows.length}</small>
        </h3>
        {rows.map(({ id, name, distance, module, chain, link }) => (
          <div key={id}>
            <Button className="line cg-row" onClick={() => choose(String(id))}>
              <span className="cg-dot" style={{ backgroundColor: distance === 1 ? '#af9bfc' : '#65cdb2' }} />
              <span className="cg-link">
                {name}
                <small>
                  {module}
                  {distance > 1 ? ' · ' + distance + ' hops' : ''}
                </small>
                {distance > 1 && (
                  <small>
                    Via{' '}
                    {chain
                      .slice(0, -1)
                      .map((l) => graph.nodes[l.from].name)
                      .join(' → ')}
                  </small>
                )}
              </span>
            </Button>
            <Button
              variant="quiet"
              onClick={() => inspect(link)}
              aria-label={'Inspect ' + name + '.' + link.field}
            >
              .{link.field} · {link.confidence} confidence <ArrowUpRight />
            </Button>
          </div>
        ))}
      </Panel>
    )
  }
  return (
    <>
      <p>
        Models to review if {graph.nodes[result.root].name} changes. Each path follows inferred field
        references across the saved map.
      </p>
      {section('Direct dependents', result.direct)}
      {section('Indirect dependents', result.indirect)}
    </>
  )
}
