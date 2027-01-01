import { catalog, type IntegrationId } from './integrationCatalog.ts'

const featured = ['googlecalendar', 'github', 'linear', 'jira', 'slack'] as const
export const setupApps = [
  ...featured.map((id) => catalog.find((app) => app.id === id)!),
  ...catalog.filter((app) => !featured.some((id) => id === app.id)),
]
export const featuredCount = featured.length

export const setupHints: Record<IntegrationId, string> = {
  googlecalendar: 'See meetings and find time to focus.',
  github: 'Find pull requests waiting for review.',
  asana: 'Review open tasks from one project.',
  clickup: 'Follow task status in a list.',
  todoist: 'See active tasks and priorities.',
  linear: 'See issues assigned to you.',
  jira: 'Follow your sprint and spot blockers.',
  slack: 'Turn mentions into follow-up tasks.',
  gitlab: 'Review open and merged requests.',
  confluence: 'Keep project specs and decisions handy.',
  gmail: 'Turn email threads into tasks or drafts.',
  googlemeet: 'Bring transcripts into meeting notes.',
  googledrive: 'Find files and link them to projects.',
  notion: 'Keep shared pages close to your work.',
  grafana: 'Check alerts from your services.',
  pagerduty: 'Track on-call shifts and incidents.',
  sentry: 'Review unresolved issues and their last-seen state.',
  datadog: 'Check monitor states and actionable monitor links.',
}
