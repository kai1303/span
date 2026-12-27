import { quarterKey, type Review } from '../people/growth/skills/assessment.ts'

// Explicit fictional observations, used only in the example workspace.
export function exampleSkills(today: string): Review[] {
  return [
    {
      quarter: quarterKey(today),
      target: 4,
      ratings: {
        technical: {
          self: 4,
          manager: 4,
          note: 'Traced intermittent checkout failures to a connection pool limit and shared the fix with two teams.',
        },
        design: {
          self: 4,
          manager: 3,
          note: 'Proposed staged migration with a fallback. The next step is to align retry policies across services.',
          record: 'migrate',
        },
        quality: {
          self: 4,
          manager: 4,
          note: 'Introduced contract tests that both checkout clients now run before release.',
        },
        solving: {
          self: 4,
          manager: 4,
          note: 'Reproduced duplicate payments in a test environment and coordinated a fix across services.',
        },
        ownership: {
          self: 4,
          manager: 3,
          note: 'Owned the payment rollout checklist and raised the certification risk ahead of launch.',
        },
        delivery: {
          self: 3,
          manager: 3,
          note: 'Split the migration into reversible releases and renegotiated the launch date with Product.',
        },
        communication: {
          self: 4,
          manager: 3,
          note: 'Explained the rollout plan to Support. The handoff still needed clarification about escalation.',
        },
        leadership: {
          self: 3,
          manager: 2,
          note: 'Paired with a new engineer on checkout tests. Ongoing mentoring is a goal for next quarter.',
        },
        impact: {
          self: 3,
          manager: 3,
          note: 'Used checkout abandonment data to prioritize a simpler retry flow.',
        },
        operations: {
          self: 4,
          manager: 3,
          note: 'Ran a rollback drill and updated the production checklist.',
        },
      },
    },
    {
      quarter: quarterKey(today, -1),
      target: 3,
      ratings: {
        design: { self: 3, manager: 3, note: 'Documented trade-offs between two payment providers.' },
        delivery: {
          self: 3,
          manager: 2,
          note: 'Delivered the provider adapter. Dependencies surfaced during integration.',
        },
        ownership: {
          self: 3,
          manager: 3,
          note: 'Followed the new adapter from implementation through its first production test.',
        },
        leadership: { self: 2, manager: 2, note: 'Helped a teammate set up the development environment.' },
      },
    },
  ]
}
