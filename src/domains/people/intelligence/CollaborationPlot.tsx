import { useState } from 'react'
import { BubbleChart, Button, Panel } from '../../../design-system'
import { example } from '../../workspace/repository'
import type { SummaryProps } from '../../contracts'
import { collaborationPlot } from './chartData'
import type { teamActivity } from './contributions'
import { Sources } from './Sources'

export function CollaborationPlot({
  activity,
  view,
}: {
  activity: ReturnType<typeof teamActivity>
  view: SummaryProps
}) {
  const points = collaborationPlot(activity)
  const [key, pick] = useState('')
  const selected = points.find((p) => p.key === key)
  if (!points.length) return null
  const markers = points.map((p) => ({
    text: p.text,
    selected: selected === p,
    choose: () => pick(p === selected ? '' : p.key),
  }))
  const count = points.reduce((sum, p) => sum + p.members.length, 0)
  return (
    <Panel className="pane pi-card pi-plot" aria-label="Authorship and reviews">
      <h2>Authorship and reviews</h2>
      <strong>
        {points.filter((p) => p.x && p.y).reduce((n, p) => n + p.members.length, 0)} of {count} active members
        both authored and reviewed PRs
      </strong>
      <small>
        Each point shows a linked member’s observed activity on merged PRs. Matching counts share a numbered
        point.
      </small>
      <BubbleChart
        label="Merged and reviewed PRs"
        xLabel="Merged"
        yLabel="Reviewed"
        sizeLabel="Activity"
        data={points}
        markers={markers}
      />
      <div className="line pi-tools">
        {points.map((p, i) => (
          <Button variant="pill" key={p.key} aria-pressed={p === selected} onClick={markers[i].choose}>
            {p.label} · {p.x} merged · {p.y} reviewed
          </Button>
        ))}
      </div>
      {selected?.members.map((m, i) => (
        <Sources
          key={i}
          title={m.name}
          rows={m.rows}
          open={view.open}
          close={() => pick('')}
          example={example}
        />
      ))}
    </Panel>
  )
}
