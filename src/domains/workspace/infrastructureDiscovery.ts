import type { Observation, Topology } from '../operations/infrastructure.ts'
import type { Connection, Entry } from './knowledgeMap.ts'
import { signatures } from './graphSchema.ts'

const verbs = new Map(signatures.map((s) => [s.id, s.verb]))

// Only fresh, service-mapped observations enter this projection. Derived nodes are
// disposable and share the enclosing graph's cluster and namespace identity.
export function discoverInfrastructure(
  live: Topology,
  entries: Map<string, Entry>,
  workloads: Map<string, string>,
  namespace: string,
  resource: (type: string, name: string, observation?: Observation) => string,
  connect: (from: string, to: string, predicate: string, verb: string) => Connection,
) {
  const seen = new Set<string>()
  const names = new Map(live.services.map(({ id, name }) => [id, name]))
  for (const row of [...live.observations, ...(live.discoveries ?? [])]) {
    const service = row.service
    if (!entries.get(service)?.row?.service || !names.has(service)) continue
    const link = (from: string, to: string, predicate: string) => {
      const key = JSON.stringify([from, to, predicate])
      if (seen.has(key)) return
      seen.add(key)
      connect(from, to, predicate, verbs.get(predicate)!).observation = row
    }
    const node = (type: string, name: string) =>
      resource(type, name, { service, source: row.source, kind: 'discovery', text: row.text })
    if (
      row.kind === 'dependsOn' &&
      row.to &&
      names.has(row.to) &&
      entries.get(row.to)?.row?.service &&
      ['Tempo', 'Jaeger', 'VictoriaMetrics'].includes(row.source)
    ) {
      const flow = node('data flow', names.get(service) + ' → ' + names.get(row.to))
      link(flow, service, 'flowOrigin')
      link(flow, row.to, 'flowDestination')
    }
    const d = row.discovery
    if (!d) continue
    if (d.microservice) link(service, node('microservice', d.microservice), 'comprisesMicroservice')
    for (const queue of d.publishes ?? []) link(service, node('queue', queue), 'publishesTo')
    for (const queue of d.consumes ?? []) link(service, node('queue', queue), 'consumesFrom')
    if (d.cache) link(service, node('cache', d.cache), 'usesCache')
    if (d.external) {
      const external = node('external dependency', d.external)
      link(service, external, 'requiresExternal')
      if (d.dns) link(node('dns', d.dns), external, 'dnsTarget')
    }
    if (d.pod) {
      const pod = node('pod', d.pod)
      link(pod, namespace, 'podNamespace')
      const workload = workloads.get(service)
      if (workload && row.source === 'Kubernetes') link(workload, pod, 'managesPod')
      if (d.node) {
        const host = node('node', d.node)
        link(pod, host, 'scheduledOn')
        if (live.context) link(host, resource('cluster', live.context), 'inCluster')
      }
      for (const name of d.runtimeContainer ? [d.runtimeContainer] : (d.containers ?? [])) {
        const container = node('container', d.pod + ' / ' + name)
        link(pod, container, 'containsContainer')
        // An OTLP runtime identity binds this container to the service. Other containers can be sidecars.
        if (d.runtimeContainer) link(container, service, 'runsService')
      }
    }
    if (row.kind === 'cloud' && row.name && d.vpc)
      link(resource('cloud resource', row.source + ' · ' + row.name, row), node('vpc', d.vpc), 'inVpc')
    for (const host of d.balancers ?? []) {
      const target =
        row.kind === 'route' && row.name ? resource('route', row.source + ' · ' + row.name, row) : service
      const lb = node('load balancer', 'LB · ' + host)
      link(node('dns', host), lb, 'dnsTarget')
      link(lb, target, 'forwardsTraffic')
    }
    const sla = d.sla && node('sla', d.sla)
    if (sla) link(service, sla, 'serviceAgreement')
    if (d.slo) {
      const slo = node('slo', d.slo)
      link(service, slo, 'serviceTarget')
      if (sla) link(sla, slo, 'slaObjective')
      const budget = d.budget && node('error budget', d.slo + ' / ' + d.budget)
      if (budget) link(slo, budget, 'errorBudget')
      if (row.kind === 'alert')
        link(
          resource('alert', row.source + ' · ' + row.text + ' · ' + service, row),
          budget || slo,
          'monitorsTarget',
        )
    }
    if (d.rotation) link(node('on-call rotation', d.rotation), service, 'rotationCoverage')
    if (d.incident) {
      const incident = entries.get(d.incident)?.row?.incident
      if (incident?.serviceId !== service || incident.environment !== live.environment) continue
      const cause = d.cause && node('root cause', d.cause)
      if (cause) link(d.incident, cause, 'incidentCause')
      if (d.postmortem) {
        const review = node('postmortem', d.postmortem)
        link(review, d.incident, 'reviewsIncident')
        if (cause) link(review, cause, 'identifiesCause')
      }
    }
  }
}
