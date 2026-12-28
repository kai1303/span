import type { ReactNode } from 'react'
import type { RecordItem } from '../../../workspace'
import { PeopleJourney } from '../PeopleJourney'
import { Checklist } from './Checklist'
import { SystemRows } from './MemberAccess'
import { stages, type Plan, type Task } from './model'
import './journey.css'

type Props = {
  people: RecordItem[]
  plan: Plan
  children: ReactNode
  access: ReactNode
  reorder: (stage: number, tasks: Task[]) => Promise<void>
  keepCurrentOpen: boolean
}

export function OnboardingJourney({ people, plan, children, access, keepCurrentOpen, reorder }: Props) {
  return (
    <PeopleJourney
      name="Onboarding"
      stage={plan.stage}
      keepCurrentOpen={keepCurrentOpen}
      stages={stages.map((name, i) => {
        const items = plan.lists[i]
        return {
          name,
          done: items.filter((t) => t.done).length,
          total: items.length,
          content:
            i === 1 ? (
              access || <SystemRows systems={items} {...{ people, plan }} />
            ) : i === plan.stage ? (
              children
            ) : (
              <Checklist stage={i} {...{ people, plan, reorder }} template={false} />
            ),
        }
      })}
    />
  )
}
