import { Button, Panel } from './design-system/primitives'
import { useState } from 'react'
import { Layers, RotateCcw } from 'lucide-react'
import { dateKey, moveDay } from './design-system/dates'
import { ProjectReview } from './domains/delivery/ProjectReview'
import { projectUpdate } from './domains/delivery/review'
import { draftItem, type RecordItem } from './workspace'

const today = dateKey(new Date())
function examples() {
  const items: RecordItem[] = []
  function add(
    id: string,
    title: string,
    goal: string,
    lead: string,
    days: number,
    done: number,
    total: number,
    note?: string,
  ) {
    const owner = id + '-lead',
      objectiveId = id + '-goal'
    const project: RecordItem = {
      ...draftItem('project'),
      id,
      title,
      owner,
      objectiveId,
      status: total ? 'In Progress' : 'Planned',
      target: moveDay(today, days),
    }
    items.push(
      project,
      { ...draftItem('person'), id: owner, title: lead },
      { ...draftItem('objective'), id: objectiveId, title: goal },
    )
    for (let i = 0; i < total; i++)
      items.push({
        ...draftItem('issue', false, id),
        title: 'Task ' + (i + 1),
        status: i < done ? 'Completed' : 'In Progress',
      })
    if (note)
      items.push({ ...projectUpdate(project, note, moveDay(today, -2)), updated: Date.now() - 172800000 })
  }
  add(
    'payments',
    'Payment migration',
    'Reduce checkout failures',
    'Maya Chen',
    10,
    9,
    11,
    'The new processor is handling 10% of traffic. We need certification before the next rollout.',
  )
  add(
    'processor',
    'Processor approval',
    'Certify the new provider',
    'Leo Tran',
    4,
    5,
    9,
    'The provider confirmed a review slot for Thursday.',
  )
  add(
    'checkout',
    'Checkout reliability',
    'Cut failed payments by half',
    'Sana Patel',
    19,
    7,
    10,
    'Retry handling shipped. Monitoring failed payments this week.',
  )
  add('search', 'Search migration', 'Keep search under 200 ms', 'Theo Park', -1, 6, 8)
  add('capacity', 'Capacity review', 'Plan for peak traffic', 'Iris Lee', 28, 0, 0)
  items.push({
    ...draftItem('risk', false, 'payments'),
    category: 'Dependency',
    sourceId: 'processor',
    title: 'Certification pending',
    health: 'Medium',
  })
  return items
}
export function DeliveryExamples() {
  const [items, set] = useState(examples)
  const [version, reset] = useState(0)
  return (
    <Panel id="delivery-components">
      <div className="line lib-head">
        <Layers />
        <h2>Project review</h2>
        <small>Sample data</small>
        <Button
          type="button"
          variant="quiet"
          className="end"
          onClick={() => {
            reset((v) => v + 1)
            set(examples())
          }}
        >
          <RotateCcw />
          Reset
        </Button>
      </div>
      <ProjectReview
        preview
        key={version}
        rows={items.filter((r) => r.kind === 'project')}
        items={items}
        today={today}
        save={async (item) => {
          await new Promise((resolve) => setTimeout(resolve, 650))
          set((rows) => (rows === items ? [{ ...item, updated: Date.now() }, ...rows] : rows))
        }}
      />
    </Panel>
  )
}
