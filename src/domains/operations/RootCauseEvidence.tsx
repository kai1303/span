import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { ArrowUpRight } from 'lucide-react'
import { Anchor } from '../../design-system'
import type { IncidentTrace } from '../workspace/incidentTrace'
import { timestamp } from './domain'
import { runbookSteps } from './runbooks'

export function RootCauseEvidence({ cause }: { cause: IncidentTrace }) {
  const { suspect, confirmed, incident, active } = cause
  const book = active ? suspect.match?.book : undefined
  return (
    <>
      <h3>Evidence</h3>
      {confirmed && (
        <div className="infra-signal">
          <small>Incident</small>
          <span>
            {incident.title} lists this deployment as its cause. Deployed {timestamp(confirmed.deployment.at)}
            .
          </span>
        </div>
      )}
      {suspect.steps.length > 0 && (
        <div className="infra-signal">
          <small>Dependency</small>
          <span>
            {[cause.root, ...suspect.steps.map((s) => s.to)]
              .map((id) => cause.labels.get(id) ?? 'Service')
              .join(' → ')}
          </span>
        </div>
      )}
      {suspect.signals.map((row, i) => (
        <div className="infra-signal" key={i}>
          <small>{row.source}</small>
          <span>
            {row.name && row.kind === 'cloud' ? row.name + ' · ' : ''}
            {row.text}
          </span>
        </div>
      ))}
      {!confirmed &&
        suspect.outages.map((row) => (
          <div className="infra-signal" key={row.id}>
            <small>{row.incident.severity}</small>
            <span>{row.title}</span>
          </div>
        ))}
      <h3>Recommended recovery</h3>
      {book ? (
        <>
          <Anchor className="line infra-book" href={'#/documents/' + encodeURIComponent(book.id)}>
            <TwoToneIcon {...workspaceGlyphs.impact} size="auto" />
            {book.title}
            <ArrowUpRight />
          </Anchor>
          {runbookSteps(book).map(([label, steps]) =>
            steps.length ? (
              <div className="infra-signal" key={label}>
                <small>{label === 'Proposed recovery' ? 'Recover' : label}</small>
                {steps.length === 1 ? (
                  <span>{steps[0]}</span>
                ) : (
                  <ol>
                    {steps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                )}
              </div>
            ) : null,
          )}
        </>
      ) : (
        <small>
          {active
            ? 'No single runbook matches this service, environment and symptoms.'
            : 'Recovery steps are only shown for active incidents.'}
        </small>
      )}
    </>
  )
}
