import { newPlan } from '../delivery/capacity/model.ts'
import type { RecordItem } from '../../workspace.ts'

// Synthetic estimates for the EM example only. Each tuple describes both approaches.
const examples = new Map<string, [number, number, number, number, number, boolean]>([
  ['pay-routing', [16, 2, 2, 8, 4, false]],
  ['pay-rollback', [8, 1, 1, 3, 2, true]],
  ['ops-drill', [12, 2, 2, 8, 4, false]],
  ['ops-cache', [10, 1, 2, 6, 3, true]],
  ['search-weight', [12, 1, 2, 6, 3, false]],
  ['search-bench', [8, 1, 1, 4, 2, true]],
  ['mobile-card', [6, 1, 1, 4, 2, true]],
  ['mobile-wallet', [12, 2, 2, 4, 3, false]],
  ['mobile-return', [8, 2, 1, 4, 3, true]],
  ['usage-schema', [12, 2, 2, 5, 4, false]],
])

export function sampleCapacity(items: RecordItem[], today: string) {
  const plan = newPlan(items, today)
  plan.team = plan.team.map((member) => ({ ...member, support: member.id === 'maya' ? 8 : 4 }))
  plan.work = plan.work.flatMap((row) => {
    const values = examples.get(row.id)
    if (!values) return []
    const [build, review, prep, runtime, verify, delegate] = values
    return [
      {
        ...row,
        build,
        review,
        prep,
        runtime,
        verify,
        reviewer: row.owner === 'maya' ? 'leo' : 'maya',
        mode: delegate ? ('delegated' as const) : ('assisted' as const),
      },
    ]
  })
  return plan
}

// Previous sprint estimates for completed example tickets only.
export const sampleHistory: import('../delivery/capacity/model.ts').Estimate[] = [
  { id: 'ops-alerts', owner: 'maya', reviewer: 'leo', mode: 'assisted', build: 4, review: 1 },
  {
    id: 'search-baseline',
    owner: 'maya',
    reviewer: 'leo',
    mode: 'delegated',
    prep: 1,
    runtime: 3,
    verify: 1.5,
  },
  { id: 'mobile-events', owner: 'leo', reviewer: 'maya', mode: 'assisted', build: 6, review: 1.5 },
]
