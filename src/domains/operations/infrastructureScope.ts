import { environments } from './domain.ts'
import type { Topology } from './infrastructure.ts'

export const keyOf = (s: Topology) => JSON.stringify([s.context, s.namespace])
export const nameOf = (s: Topology) =>
  [s.context, s.namespace].filter(Boolean).join(' / ') || 'Managed connection'

export function infrastructureScope(live: Topology, query?: string) {
  const params = new URLSearchParams(query)
  const environment = environments.find((e) => e === params.get('environment')) ?? ''
  const all = live.scopes ?? (live.status === 'disabled' ? [] : [live])
  const choices = all.filter((s) => !environment || s.environment === environment)
  const key = params.get('scope')
  const scopes = key ? choices.filter((s) => keyOf(s) === key) : choices
  const selected = key ? scopes[0] : undefined
  // A missing or filtered-out service must never fall back to telemetry from the full fleet.
  const single = scopes.length === 1 ? scopes[0] : undefined
  const filtered: Topology = single
    ? { ...live, ...single, scopes }
    : {
        ...live,
        scopes,
        environment: environment || undefined,
        context: undefined,
        namespace: undefined,
        at: undefined,
        coverage: new Set(),
        ambiguousGrafana: new Set(scopes.flatMap((s) => [...s.ambiguousGrafana])),
        lastKnownServiceIds: undefined,
        discoveries: [],
        observations: [],
        services: scopes.flatMap((s) => s.services),
        missing: scopes.flatMap((s) => s.missing),
      }
  return { environment, all, choices, selected, scopes, filtered, key }
}

// A missing cluster still has a route key even when it cannot be resolved to a live scope.
type ScopeTarget = Topology | string | null

export function infrastructureLink(
  view: string,
  scope?: ScopeTarget,
  environment?: string,
  service?: string,
) {
  const q = new URLSearchParams({ view: view.toLowerCase() })
  if (scope) q.set('scope', typeof scope === 'string' ? scope : keyOf(scope))
  if (environment) q.set('environment', environment)
  if (service) q.set('service', service)
  return '#/infrastructure?' + q
}

export function knowledgeTopologyLink(scope?: ScopeTarget, environment?: string) {
  const q = new URLSearchParams({ domain: 'Infrastructure' })
  if (scope) q.set('scope', typeof scope === 'string' ? scope : keyOf(scope))
  if (environment) q.set('environment', environment)
  return '#/knowledge?' + q
}

export function incidentGraphLink(id: string, scope?: ScopeTarget, environment?: string, embedded = false) {
  const graph = embedded
    ? infrastructureLink('Topology', scope, environment)
    : knowledgeTopologyLink(scope, environment)
  return graph + '&incident=' + encodeURIComponent(id)
}
