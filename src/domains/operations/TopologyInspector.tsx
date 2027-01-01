import { createPortal } from 'react-dom'
import { AnimatePresence } from 'motion/react'
import { useCallback } from 'react'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { Anchor, Button, HealthIndicator, Modal } from '../../design-system'
import type { Entry, knowledgeMap } from '../workspace/knowledgeMap'
import type { IncidentTrace, ServiceImpact } from '../workspace/incidentTrace'
import { RootCauseEvidence } from './RootCauseEvidence'
import { ServiceImpactDetails } from './ServiceImpactDetails'
import type { Topology } from './infrastructure'
import './topology-inspector.css'

type Props = {
  model: ReturnType<typeof knowledgeMap>
  entries: Entry[]
  entry: Entry
  onDialog?: (dialog: HTMLDialogElement | null) => void
  cause?: IncidentTrace
  impact?: ServiceImpact
  scope?: Topology
  pick: (id?: string) => void
  investigate: (id: string) => void
}

const relations: Record<string, string> = {
  '← serves': 'Workload',
  '← uses cloud resource': 'Service',
  '← guides recovery of': 'Runbook',
  'guides recovery of': 'Service',
  '← documents runbook': 'Document',
  'documents runbook': 'Runbook',
  '← routes to': 'Route',
  '← warns about': 'Alert',
  '← hosts namespace': 'Cluster',
  '← hosts workload': 'Namespace',
  '← reconciles': 'Application',
  'hosts namespace': 'Namespace',
  'hosts workload': 'Workload',
  'uses cloud resource': 'Cloud resource',
  serves: 'Service',
  reconciles: 'Workload',
  'routes to': 'Routes to',
  'warns about': 'Service',
}

export function InfrastructurePreview({
  host,
  entry,
  ...props
}: Omit<Props, 'entry'> & { host: HTMLElement | null; entry?: Entry }) {
  const root = host?.closest('.dm')
  return root
    ? createPortal(
        <AnimatePresence>
          {entry && <TopologyInspector key="node" entry={entry} {...props} />}
        </AnimatePresence>,
        root,
      )
    : null
}

function TopologyInspector({
  model,
  entries,
  entry,
  scope,
  pick,
  investigate,
  onDialog,
  cause,
  impact,
}: Props) {
  const register = useCallback(
    (el: HTMLDivElement | null) => onDialog?.(el?.closest('dialog') ?? null),
    [onDialog],
  )
  const resource = model.infrastructure.get(entry.id)
  const service = entry.row?.service
  const signals = resource?.observation
    ? [resource.observation]
    : (scope?.observations.filter((o) => o.service === entry.id && o.kind !== 'dependsOn') ?? [])
  const visible = new Set(entries.map((e) => e.id))
  const connections = new Map<string, { target: Entry; relation: string }>()
  for (const n of model.neighbors.get(entry.id) ?? []) {
    if (!visible.has(n.id)) continue
    const label = n.label.split(' · ')[0]
    const relation = relations[label] ?? label
    connections.set(JSON.stringify([n.id, relation]), { target: model.entries.get(n.id)!, relation })
  }
  const type = service ? 'Service' : entry.row ? entry.type : entry.branch
  const trace = cause ?? impact?.trace
  const context = trace
    ? [
        cause && entry.id !== cause.suspect.id && cause.labels.get(cause.suspect.id),
        trace.environment,
        resource?.cluster || scope?.context,
        impact && service?.teamName,
      ]
        .filter(Boolean)
        .join(' · ')
    : scope
      ? [scope.context, scope.namespace, scope.environment].filter(Boolean).join(' · ')
      : [resource?.cluster, resource?.namespace, resource?.environment]
          .filter((part) => part && part !== resource?.name)
          .join(' · ')
  const name = trace?.labels.get(entry.id) ?? resource?.name ?? entry.label

  return (
    <Modal
      size="corner"
      title={
        impact
          ? 'Service impact'
          : cause
            ? cause.confirmed
              ? 'Recorded cause'
              : 'Suspected root cause'
            : type
      }
      contentKey={entry.id}
      onClose={() => pick()}
      headerAction={
        cause?.confirmed ? (
          <Anchor
            className="quiet"
            aria-label="Open deployment"
            href={'#/deployments/' + encodeURIComponent(entry.id)}
          >
            <ArrowUpRight />
          </Anchor>
        ) : (
          service && (
            <Anchor
              className="quiet"
              aria-label="Open service"
              href={'#/services/' + entry.id + '?tab=dependencies'}
            >
              <ArrowUpRight />
            </Anchor>
          )
        )
      }
      footer={
        trace ? (
          <Anchor
            className="line quiet infra-incident-link"
            href={'#/incidents/' + encodeURIComponent(trace.incident.id)}
          >
            <span className="clip">{trace.incident.title}</span> <ArrowUpRight />
          </Anchor>
        ) : (
          service && (
            <Button variant="pill" onClick={() => investigate(entry.id)}>
              Investigate <ArrowUpRight />
            </Button>
          )
        )
      }
    >
      <div className="infra-preview" data-incident={!!trace || undefined} ref={register}>
        <h2>{name}</h2>
        {context && context !== name && <small>{context}</small>}
        {cause && <RootCauseEvidence cause={cause} />}
        {impact && <ServiceImpactDetails impact={impact} pick={pick} />}
        {service && !trace && (
          <dl>
            <dt>Owner</dt>
            <dd>{service.teamName}</dd>
            <dt>Tier</dt>
            <dd>{service.tier}</dd>
          </dl>
        )}
        {!trace &&
          signals.map((row, i) => (
            <div className="infra-signal" key={i}>
              <small>{row.source}</small>
              {row.unhealthy ? (
                <HealthIndicator label={row.text} color="var(--negative)" />
              ) : (
                <span>{row.text}</span>
              )}
            </div>
          ))}
        <h3>
          Connections <small>{connections.size}</small>
        </h3>
        {[...connections].map(([key, { target, relation }]) => (
          <Button key={key} className="line infra-connection" onClick={() => pick(target.id)}>
            <small>{relation}</small>
            <span className="clip">{model.infrastructure.get(target.id)?.name ?? target.label}</span>
            <ChevronRight className="end" />
          </Button>
        ))}
        {!connections.size && <small>No connections in this view.</small>}
      </div>
    </Modal>
  )
}
