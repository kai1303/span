import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { Plus } from 'lucide-react'
import { Button, Checkbox, Panel } from '../../design-system/primitives'
import { shortDate } from '../../collections/labels'
import { useRecordRows } from '../../collections/useRecordRows'
import type { Drafts } from '../../editor/drafts'
import type { RecordItem } from '../../workspace'
import type { SummaryProps } from '../contracts'

type Props = Pick<SummaryProps, 'open' | 'today'> & {
  drafts: Drafts
  actions: RecordItem[]
  add?: () => void
}

export function FollowUps({ actions, add, today, open, drafts }: Props) {
  const rowProps = useRecordRows()
  return (
    <Panel className="oo-section" data-record-group>
      <div className="line">
        <h2 className="line">
          <TwoToneIcon {...workspaceGlyphs.tasks} size="auto" />
          Outstanding follow-ups <small>{actions.length}</small>
        </h2>
        {add && (
          <Button variant="quiet" className="end" onClick={add}>
            <Plus /> Follow-up
          </Button>
        )}
      </div>
      {!actions.length && <small>No open follow-ups</small>}
      {actions.map((action) => {
        const draft = drafts.forRecord(action)
        return (
          <div key={action.id} className="line">
            <Checkbox
              aria-label={'Complete ' + action.title}
              disabled={draft.saving}
              checked={draft.item.status === 'Completed' && !draft.error}
              onChange={() => {
                draft.update({ status: 'Completed' })
                void draft.commit()
              }}
            />
            <Button className="line oo-row" {...rowProps(action)} onClick={() => open(action)}>
              {action.title}
              {action.target && (
                <small className="end" data-late={action.target < today}>
                  {shortDate(action.target, today)}
                </small>
              )}
            </Button>
          </div>
        )
      })}
    </Panel>
  )
}
