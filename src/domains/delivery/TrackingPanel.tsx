import { useState } from 'react'
import { MilestoneTracker, ProjectProgressGraph, ResourceList, Button } from '../../design-system'
import type { DetailProps } from '../contracts'
import type { Drafts } from '../../editor/drafts'
import { reviewProject } from './review'
import { progressHistory, projectMilestones } from './tracking'
import { UpdateComposer } from './UpdateComposer'

export type TrackingProps = DetailProps & {
  drafts: Drafts
  save: (item: DetailProps['item']) => Promise<void>
}
export function Tracking({ item, items, today, open, create, drafts, save }: TrackingProps) {
  const [editing, edit] = useState(false)
  const review = reviewProject(item, items, today)
  const milestones = projectMilestones(item.id, items)
  const record = (id: string) => items.find((r) => r.id === id)!
  const failed = milestones.map((m) => drafts.forRecord(record(m.id))).find((d) => d.error)
  const resources = items.flatMap((r) =>
    r.projectId === item.id && (r.kind === 'link' || r.kind === 'document') && r.category !== 'Project update'
      ? [
          {
            id: r.id,
            title: r.title,
            kind: r.kind,
            subtitle: r.kind === 'link' ? URL.parse(r.body)?.hostname : undefined,
          },
        ]
      : [],
  )
  return (
    <div className="dl-tracking">
      <ProjectProgressGraph points={progressHistory(review, today)} />
      <MilestoneTracker
        items={milestones}
        open={(id) => open(record(id))}
        add={() => create('issue', { projectId: item.id, labels: ['Milestone'] })}
        pending={milestones.some((m) => drafts.forRecord(record(m.id)).saving)}
        toggle={(id) => {
          const draft = drafts.forRecord(record(id))
          draft.update({ status: draft.item.status === 'Completed' ? 'In Progress' : 'Completed' })
          void draft.commit()
        }}
      />
      {failed && (
        <div className="line" role="alert">
          {failed.error}
          <Button variant="pill" onClick={() => void failed.commit()}>
            Retry
          </Button>
          <Button variant="quiet" onClick={failed.discard}>
            Discard
          </Button>
        </div>
      )}
      <ResourceList
        items={resources}
        open={(id) => open(record(id))}
        add={(kind) => create(kind, { projectId: item.id })}
      />
      <UpdateComposer {...{ review, today, save, editing, edit }} />
    </div>
  )
}
