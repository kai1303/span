import { environments, type Deployment } from './domain.ts'
import type { Catalog } from './catalog.ts'
import type { RecordItem } from '../../workspace.ts'

export const serviceTabs = ['Overview', 'Deployments', 'Incidents', 'DORA metrics', 'Dependencies'] as const
export type ServiceTab = (typeof serviceTabs)[number]
const tabs: Record<ServiceTab, string> = {
  Overview: 'overview',
  Deployments: 'deployments',
  Incidents: 'incidents',
  'DORA metrics': 'dora',
  Dependencies: 'dependencies',
}

export function serviceView(query: string) {
  const params = new URLSearchParams(query)
  const tab = serviceTabs.find((label) => tabs[label] === params.get('tab')) ?? 'Overview'
  const environment = environments.find((e) => e === params.get('environment'))
  return { tab, environment }
}

export function servicePath(id: string, tab: ServiceTab, query = '') {
  const params = new URLSearchParams(query)
  if (tab === 'Overview') params.delete('tab')
  else params.set('tab', tabs[tab])
  return 'services/' + id + (params.size ? '?' + params : '')
}

// Rollbacks identify the withdrawn release. Infer a fallback from earlier releases in the same environment.
export function serviceHistory(c: Catalog, id: string) {
  const releases = c.deployments.filter((row) => row.deployment.serviceId === id)
  const incidents = c.incidents.filter((row) => row.incident.serviceId === id)
  const versions = environments.map((environment) => {
    const reached = releases.filter(
      ({ deployment: d }) =>
        d.environment === environment && d.at <= c.now && d.outcome !== 'Pipeline failed',
    )
    const rollback = reached[0]?.deployment.outcome === 'Rolled back' ? reached[0] : undefined
    const current = reached.find((row) => row.deployment.outcome !== 'Rolled back')
    const ambiguous =
      current &&
      reached.some(
        (row) =>
          row !== current &&
          row.deployment.at === current.deployment.at &&
          row.deployment.outcome !== 'Rolled back',
      )
    return { environment, current: ambiguous ? undefined : current, rollback, ambiguous }
  })
  const ids = new Set(c.byId.get(id)?.service?.dependencies)
  const dependencies = c.services.filter((s) => ids.has(s.id))
  const dependents = c.services.filter((s) => s.service.dependencies?.includes(id))
  return { releases, incidents, versions, dependencies, dependents }
}

export function releaseForService(
  service: RecordItem | undefined,
  environment: Deployment['environment'],
  now: number,
) {
  const deployment: Deployment = {
    serviceId: service?.id ?? '',
    environment,
    at: Math.floor(now / 60000) * 60000,
    outcome: 'Deployed',
  }
  return { deployment, projectId: service?.projectId ?? '' }
}
