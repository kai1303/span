import type { IncidentTrace } from '../domains/workspace/incidentTrace.ts'
import type { Model } from '../domains/workspace/knowledgeTrace.ts'

// Serialize a bounded slice of the freshly computed trace. Only a complete procedure
// may be offered for recovery, so an approval condition cannot be lost to truncation.
export function incidentEvidence(trace: IncidentTrace, model: Model, focus: string) {
  const { suspect, incident, confirmed, lead, active, blast, root } = trace
  const title = (id: string) => trace.labels.get(id)?.slice(0, 90)
  const signals = (id: string, count: number) =>
    (trace.signals.get(id) ?? []).slice(0, count).map((s) => ({
      source: s.source,
      observation: s.text.slice(0, 140),
    }))
  const book = active && lead ? suspect.match?.book : undefined
  const procedure = book && {
    title: book.title,
    href: '#/documents/' + encodeURIComponent(book.id),
    diagnostics: book.diagnostics,
    proposedRecovery: book.recovery,
    verification: book.verification,
  }
  const oversized = !!procedure && JSON.stringify(procedure).length > 1100
  const rotation =
    lead &&
    active &&
    model.links.find((l) => l.predicate === 'rotationCoverage' && l.to === suspect.id && l.observation)
  const review = trace.recovery
  const checks = review?.services
    .slice()
    .sort((a, b) => Number(a.status === 'Verified') - Number(b.status === 'Verified'))
  const recovery = review &&
    checks && {
      decision: review.ready ? 'Ready for review' : 'Hold closure',
      rule: 'Every tracked service needs two fresh healthy trace checks and recovery of failed resources. Exposure alone does not prove failure.',
      checkedAt: review.at,
      total: checks.length,
      verified: review.verified,
      partial: checks.length > 8,
      services: checks.slice(0, 8).map((s) => ({
        service: s.name.slice(0, 64),
        status: s.status,
        exposureOnly: s.exposureOnly || undefined,
        lastFailure: s.lastFailure,
      })),
    }
  const info = {
    title: incident.title.slice(0, 160),
    severity: trace.severity,
    environment: trace.environment,
    active,
    role: trace.descriptions.get(focus)?.slice(0, 120),
    signals: signals(focus, 4),
    reportedService: title(root),
    reportedSignals: focus !== root ? signals(root, 2) : undefined,
    cause: !lead
      ? 'No cause established'
      : {
          status: confirmed ? 'Recorded deployment cause' : 'Suspected only',
          service: title(suspect.id),
          resource: trace.resource && title(trace.resource),
          signals: focus !== suspect.id ? signals(suspect.id, 4) : undefined,
          onCall: rotation ? model.infrastructure.get(rotation.from)?.name : undefined,
        },
    upstreamSamples: trace.samples.slice(0, 4).map((row) => ({
      service: model.entries.get(row.service)?.label.slice(0, 90),
      source: row.source,
      resource: row.name?.slice(0, 90),
      observation: row.text.slice(0, 120),
    })),
    exposedRoutes: trace.routes.slice(0, 4).map((route) => route.slice(0, 90)),
    runbook: oversized ? undefined : procedure,
    downstreamCount: blast.length,
    downstream: [] as {
      service?: string
      dependsOn?: string
      sources: string[]
      impact: string
      symptoms: ReturnType<typeof signals>
    }[],
    partial: oversized || trace.routes.length > 4 || trace.samples.length > 4 || suspect.signals.length > 4,
  }
  let remaining = 3700 - JSON.stringify(info).length
  for (const path of blast) {
    const edge = path.steps.at(-1)!
    const symptoms = signals(path.id, 2)
    const row = {
      service: title(path.id),
      dependsOn: title(edge.to),
      sources: edge.sources.slice(0, 4),
      impact: symptoms.length ? 'Symptoms observed' : 'Exposure only, no observed symptom',
      symptoms,
    }
    if ((trace.signals.get(path.id)?.length ?? 0) > 2 || edge.sources.length > 4) info.partial = true
    remaining -= JSON.stringify(row).length + 1
    if (remaining < 0) {
      info.partial = true
      break
    }
    info.downstream.push(row)
  }
  return { ...info, recovery }
}
