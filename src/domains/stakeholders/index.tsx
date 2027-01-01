import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { recordGlyphs } from '../../design-system/workspaceGlyphs'
import { memberPath } from '../people/memberRoutes'
import { CalendarPlus } from 'lucide-react'
import { Button, Panel } from '../../design-system/primitives'
import type { DetailProps } from '../contracts'
import { commitmentsFor, engagement } from './domain'
import { Review } from './Review'
import './stakeholders.css'
export { Fields } from './Fields'
export { DecisionPage } from './decisions/DecisionPage'
export { StakeholderPage } from './StakeholderPage'

export { CommitmentPage } from './commitments/CommitmentPage'

export function StakeholderDetail({ item, items, today, open, create, go }: DetailProps) {
  const { open: records } = commitmentsFor(items, item.id, today)
  const people = [item.id]
  const common = { people, status: 'Planned' } as const
  return (
    <Panel className="pane sh-card">
      <div className="sh-profile">
        <div className="line sh-chips">
          <h2>{engagement(item.power, item.interest) ?? 'Unassessed'}</h2>
          {item.role && <small>{item.role}</small>}
        </div>
        {item.communication && <p>{item.communication}</p>}
        <div className="line sh-chips">
          <Button variant="pill" onClick={() => go(memberPath(item.id, '1:1s', true))}>
            View 1:1s
          </Button>
          <Button variant="pill" onClick={() => create('decision', common)}>
            <TwoToneIcon {...recordGlyphs.decision} size={16} />
            Decision
          </Button>
          <Button variant="pill" onClick={() => create('commitment', common)}>
            <TwoToneIcon {...recordGlyphs.commitment} size={16} />
            Commitment
          </Button>
          <Button
            variant="pill"
            onClick={() =>
              create('meeting', {
                ...common,
                title: 'Check-in with ' + item.title,
                category: '1:1',
                start: today,
                time: '10:00',
                minutes: 30,
              })
            }
          >
            <CalendarPlus />
            Check-in
          </Button>
        </div>
      </div>
      {records.length > 0 && <Review {...{ records, today, open }} />}
    </Panel>
  )
}
