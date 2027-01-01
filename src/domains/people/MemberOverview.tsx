import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState, type ReactNode } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { Metrics } from '../../design-system/Metrics'
import { Button, Collapse, Panel } from '../../design-system/primitives'
import { useRecordRows } from '../../collections/useRecordRows'
import { shortDate } from '../../collections/labels'
import type { Drafts } from '../../editor/drafts'
import { SkillsPanel } from './growth/skills/SkillsPanel'
import type { DetailProps } from '../contracts'
import { memberSnapshot } from './snapshot'
import type { MemberTab } from './memberRoutes'
import type { GrowthDirectory } from './growth/queries'
import { careerFields, sections } from './growth/notes'

type Props = DetailProps & {
  drafts: Drafts
  now: Date
  data: GrowthDirectory
  select: (t: MemberTab) => void
  children?: ReactNode
}

export function MemberOverview({
  item,
  items,
  now,
  today,
  open,
  drafts,
  create,
  select,
  data,
  children,
}: Props) {
  const { metrics, responsibilities, owned, work, next, activeGoals } = memberSnapshot(item, items, now)
  const review = data.reviews[0]
  const rowProps = useRecordRows()
  const [more, expand] = useState(false)
  const notes = sections(item.body, careerFields).notes
  return (
    <>
      <Metrics items={metrics} />
      <SkillsPanel key={item.id} person={item} items={items} today={today} open={open} drafts={drafts} />
      <Panel className="mp-dates">
        <Button className="line" onClick={() => select('1:1s')}>
          <TwoToneIcon {...workspaceGlyphs.calendar} size={16} />
          <span>Next 1:1</span>
          <small className="end">
            {next ? shortDate(next.start, today) + ' · ' + next.time : 'Unscheduled'}
          </small>
          <ChevronRight />
        </Button>
        <Button className="line" onClick={() => select('Reviews')}>
          <TwoToneIcon {...workspaceGlyphs.reviews} size={16} />
          <span>Next review</span>
          <small className="end">
            {review ? shortDate(review.target, today) || 'Date pending' : 'Unscheduled'}
          </small>
          <ChevronRight />
        </Button>
      </Panel>
      {(
        [
          ['Responsibilities', workspaceGlyphs.delegation, responsibilities, 'No delegated responsibilities'],
          ['Projects led', workspaceGlyphs.projects, owned, 'No active projects'],
          ['Active work', workspaceGlyphs.tasks, work, 'No open tasks or commitments'],
          ['Growth goals', workspaceGlyphs.objectives, activeGoals, 'No active goals'],
        ] as const
      ).map(([title, glyph, records, empty]) => (
        <Panel className="oo-section" key={title} data-record-group>
          <div className="line">
            <h2 className="line">
              <TwoToneIcon {...glyph} size={16} />
              {title}
            </h2>
            {records === responsibilities && (
              <Button
                variant="quiet"
                className="end"
                onClick={() => create('delegation', { owner: item.id })}
              >
                <Plus /> Delegate
              </Button>
            )}
            {records === work && (
              <Button
                variant="quiet"
                className="end"
                onClick={() => create('issue', { people: [item.id], sourceId: item.id })}
              >
                <Plus />
                Follow-up
              </Button>
            )}
            {records === activeGoals && (
              <Button variant="quiet" className="end" onClick={() => select('Growth')}>
                View growth
                <ChevronRight />
              </Button>
            )}
          </div>
          {!records.length && <small>{empty}</small>}
          {records.map((r) => (
            <Button className="line oo-row" key={r.id} {...rowProps(r)} onClick={() => open(r)}>
              {r.title}
              <small className="end" data-late={!!r.target && r.target < today}>
                {shortDate(r.target, today) || r.status}
              </small>
              <ChevronRight />
            </Button>
          ))}
        </Panel>
      ))}
      {notes && (
        <Panel className="oo-section">
          <h2>Notes</h2>
          <p>{notes}</p>
        </Panel>
      )}
      <Button variant="quiet" className="mp-more" aria-expanded={more} onClick={() => expand(!more)}>
        <ChevronRight />
        Related records and activity
      </Button>
      <Collapse open={more}>{children}</Collapse>
    </>
  )
}
