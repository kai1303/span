import type { RecordItem } from '../../workspace.ts'
import type { Feed } from '../workspace/appConnections.ts'
import { reportable } from '../insights/privacy.ts'
import type { Environment } from './runbooks.ts'

export type Observation = {
  service: string
  source:
    | 'Kubernetes'
    | 'VictoriaMetrics'
    | 'Argo CD'
    | 'Grafana'
    | 'VictoriaLogs'
    | 'Loki'
    | 'Jaeger'
    | 'Tempo'
    | 'Ingress'
    | 'Gateway API'
    | 'AWS'
  discovery?: {
    microservice?: string
    publishes?: string[]
    consumes?: string[]
    cache?: string
    dns?: string
    external?: string
    pod?: string
    node?: string
    containers?: string[]
    runtimeContainer?: string
    vpc?: string
    balancers?: string[]
    slo?: string
    sla?: string
    budget?: string
    rotation?: string
    incident?: string
    cause?: string
    postmortem?: string
  }
  kind: 'discovery' | 'dependsOn' | 'workload' | 'application' | 'alert' | 'gap' | 'route' | 'cloud' | 'trace'
  text: string
  name?: string
  unhealthy?: boolean
  healthy?: boolean
  sampleAt?: number
  to?: string
}
export type Snapshot = {
  status: 'ready'
  at: number
  namespace: string
  environment: Environment
  services: { id: string; name: string }[]
  metricsEnabled?: boolean
  sources?: { name: string }[]
  missing: string[]
  observations: Observation[]
  discoveries?: Observation[]
}
export type Monitoring = (
  | Snapshot
  | {
      namespace?: string
      environment?: Environment
      status: 'disabled' | 'loading' | 'unavailable'
      lastKnownServiceIds?: string[]
    }
) & { context?: string }
export type Topology = ReturnType<typeof topology> & {
  recovery?: import('./incidentRecovery.ts').IncidentHistory[]
  enabled?: boolean
  scopes?: ReturnType<typeof topology>[]
  claims?: import('../workspace/knowledge.ts').Claim[]
}

export function topology(
  items: RecordItem[],
  snapshot: Monitoring,
  grafana: Feed | undefined,
  now: number,
  requireCluster = false,
) {
  const services = new Set(
    reportable(items)
      .filter((r) => r.service)
      .map((r) => r.id),
  )
  const scoped =
    snapshot.status === 'ready' && snapshot.at <= now + 5000 && now - snapshot.at < 180000
      ? snapshot
      : undefined
  const status = scoped ? 'ready' : snapshot.status === 'ready' ? 'stale' : snapshot.status
  const coverage = new Set(scoped?.sources?.map((s) => s.name))
  const ambiguousGrafana = new Set<string>()
  if (scoped?.metricsEnabled) coverage.add('VictoriaMetrics')
  const observations: Observation[] = []
  const discoveries: Observation[] = []
  const missing = [...(scoped?.missing ?? [])]
  if (scoped) {
    const names = new Map(scoped.services.filter((s) => services.has(s.id)).map((s) => [s.name, s.id]))
    if (names.size !== scoped.services.length) missing.push('Unmapped services')
    const ids = new Set(names.values())
    for (const row of scoped.discoveries ?? []) {
      if (row.kind === 'discovery' && ids.has(row.service)) discoveries.push(row)
    }
    for (const row of scoped.observations) {
      if (!ids.has(row.service)) continue
      if (row.kind === 'dependsOn' && (!row.to || row.service === row.to || !ids.has(row.to))) continue
      observations.push(row)
    }
    if (grafana && !grafana.paused) {
      // Connected app feeds use epoch seconds. Operations events use milliseconds.
      const syncedAt = grafana.synced * 1000
      if (grafana.error || !grafana.synced || now - syncedAt > 20 * 60000 || syncedAt > now + 5000)
        missing.push('Grafana')
      else {
        coverage.add('Grafana')
        for (const row of grafana.rows) {
          const [state, ...labels] = row.detail.split(' · ')
          const field = (key: string) => labels.find((v) => v.startsWith(key + '='))?.slice(key.length + 1)
          const service = names.get(field('service') ?? '')
          const cluster = field('cluster')
          if (!service || state !== 'active' || field('namespace') !== scoped.namespace) continue
          // Do not attribute an unlabeled alert to a cluster or count it as resolved.
          if (!cluster && requireCluster) {
            ambiguousGrafana.add(service)
            continue
          }
          if (!cluster || cluster === scoped.context) {
            const identifier = (key: string) => {
              const value = field(key)
              return value && /^[a-z0-9][a-z0-9._-]{0,119}$/i.test(value) ? value : undefined
            }
            observations.push({
              kind: 'alert',
              source: 'Grafana',
              service,
              text: row.title,
              unhealthy: true,
              discovery: {
                slo: identifier('slo'),
                sla: identifier('sla'),
                budget: identifier('error_budget'),
                rotation: identifier('on_call_rotation'),
              },
            })
          }
        }
      }
    }
  }
  return {
    evaluatedAt: now,
    coverage,
    ambiguousGrafana,
    lastKnownServiceIds: (snapshot.status === 'unavailable'
      ? snapshot.lastKnownServiceIds
      : snapshot.status === 'ready' && !scoped
        ? snapshot.services.map((s) => s.id)
        : undefined
    )?.filter((id) => services.has(id)),
    status,
    observations,
    discoveries,
    missing,
    at: scoped?.at,
    context: snapshot.context,
    namespace: snapshot.namespace,
    environment: snapshot.environment,
    services: scoped?.services.filter((s) => services.has(s.id)) ?? [],
  }
}

export type FleetSnapshot = { recovery?: Topology['recovery'] } & (
  | (Monitoring & { enabled?: boolean; scopes?: never })
  | {
      status: Monitoring['status']
      enabled: boolean
      scopes: Monitoring[]
    }
)
export function fleetTopology(
  items: RecordItem[],
  snapshot: FleetSnapshot,
  feed: Feed | undefined,
  now: number,
): Topology {
  if (!snapshot.scopes)
    return {
      ...topology(items, snapshot, feed, now),
      recovery: snapshot.recovery,
      enabled: snapshot.enabled ?? snapshot.status !== 'disabled',
    }
  if (!snapshot.scopes.length)
    return {
      ...topology(items, { status: 'disabled' }, undefined, now),
      enabled: snapshot.enabled,
      scopes: [],
    }
  const scopes = snapshot.scopes.map((scope) => {
    // An alert with no cluster label is ambiguous even if the other cluster is down.
    const ambiguous = snapshot.scopes.some((other) => other !== scope && other.namespace === scope.namespace)
    return topology(items, scope, feed, now, ambiguous)
  })
  const active = scopes.filter((s) => s.status === 'ready')
  const base =
    scopes.length === 1
      ? scopes[0]
      : {
          evaluatedAt: now,
          coverage: new Set<string>(),
          ambiguousGrafana: new Set(active.flatMap((s) => [...s.ambiguousGrafana])),
          lastKnownServiceIds: undefined,
          status: active.length
            ? 'ready'
            : scopes.some((s) => s.status === 'stale')
              ? 'stale'
              : snapshot.status,
          discoveries: active.filter((s) => s.environment === 'Production').flatMap((s) => s.discoveries),
          observations: active.filter((s) => s.environment === 'Production').flatMap((s) => s.observations),
          services: active.flatMap((s) => s.services),
          environment: 'Production' as const,
          at: active.length ? Math.max(...active.map((s) => s.at!)) : undefined,
          namespace: undefined,
          context: undefined,
          missing: scopes.flatMap((s) =>
            [...s.missing, ...(['unavailable', 'stale'].includes(s.status) ? [s.status] : [])].map((reason) =>
              [s.context, s.namespace, reason].join(' · '),
            ),
          ),
        }
  return { ...base, enabled: snapshot.enabled, scopes, recovery: snapshot.recovery }
}

export function serviceScope(live: Topology, id: string): Topology {
  const scope = live.scopes?.find((s) => s.services.some((row) => row.id === id))
  return scope ? { ...scope, claims: live.claims, recovery: live.recovery } : live
}
