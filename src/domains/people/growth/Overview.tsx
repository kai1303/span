import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { SkillsPanel } from './skills/SkillsPanel'
import { useState } from 'react'
import { ChevronRight, Pencil, Plus } from 'lucide-react'
import { Button, Collapse, Panel } from '../../../design-system/primitives'
import { shortDate } from '../../../collections/labels'
import type { ViewProps } from './types'
import { Goal } from './Goal'
import { careerFields, sections } from './notes'
import { FeedbackRow } from './Feedback'

export function Overview(props: ViewProps) {
  const { person, data, edit, add, today, switchTo } = props
  const [expanded, toggle] = useState(false)
  const { fields } = sections(person.body, careerFields)
  const next = data.reviews[0]
  const recent = data.feedback.filter((r) => r.status !== 'Canceled').slice(0, 3)
  return (
    <>
      <SkillsPanel key={person.id} {...props} />
      <Panel className="oo-section">
        <div className="line">
          <h2 className="line">
            <TwoToneIcon {...workspaceGlyphs.initiatives} size="auto" />
            Career development
          </h2>
          <Button variant="quiet" className="end" onClick={() => edit(person)}>
            <Pencil /> Edit plan
          </Button>
        </div>
        <div className="gp-plan">
          {careerFields.slice(1).map((h) => (
            <div key={h}>
              <small>{h}</small>
              <div>{fields[h] || 'Not set'}</div>
            </div>
          ))}
        </div>
      </Panel>
      <Panel className="oo-section" data-record-group>
        <div className="line">
          <h2 className="line">
            <TwoToneIcon {...workspaceGlyphs.objectives} size="auto" />
            Growth goals <small>{data.goals.length}</small>
          </h2>
          <Button variant="quiet" className="end" onClick={() => add('Growth goal')}>
            <Plus /> Add goal
          </Button>
        </div>
        {!data.goals.length && <small>No active goals</small>}
        {data.goals.map((goal) => (
          <Goal key={goal.id} {...props} goal={goal} />
        ))}
        {!!data.pastGoals.length && (
          <>
            <Button className="line gp-history" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
              <ChevronRight />
              Past goals · {data.pastGoals.length}
            </Button>
            <Collapse open={expanded}>
              {data.pastGoals.map((g) => (
                <Button key={g.id} className="line oo-row" onClick={() => edit(g)}>
                  {g.title}
                  <small className="end">{g.status}</small>
                </Button>
              ))}
            </Collapse>
          </>
        )}
      </Panel>
      <Panel className="oo-section">
        <div className="line">
          <h2 className="line">
            <TwoToneIcon {...workspaceGlyphs.recognition} size="auto" />
            Recent feedback
          </h2>
          <Button
            variant="quiet"
            className="end"
            onClick={() => (recent.length ? switchTo('Feedback') : add('Feedback'))}
          >
            {recent.length ? (
              <>
                View all <ChevronRight />
              </>
            ) : (
              <>
                <Plus /> Add feedback
              </>
            )}
          </Button>
        </div>
        {recent.length ? (
          recent.map((r) => <FeedbackRow key={r.id} {...props} note={r} compact />)
        ) : (
          <small>No feedback or recognition recorded</small>
        )}
      </Panel>
      <Panel className="oo-section">
        <div className="line">
          <h2 className="line">
            <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
            Next review
          </h2>
          <Button
            variant="quiet"
            className="end"
            onClick={() => (next ? edit(next) : add('Performance review'))}
          >
            {next ? (
              'Prepare review'
            ) : (
              <>
                <Plus /> Plan review
              </>
            )}
          </Button>
        </div>
        {next ? (
          <Button className="line oo-row" onClick={() => switchTo('Reviews')}>
            {next.title}
            <small className="end">{shortDate(next.target, today) || 'No date set'}</small>
          </Button>
        ) : (
          <small>No review scheduled</small>
        )}
      </Panel>
    </>
  )
}
