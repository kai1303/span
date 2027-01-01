import { Panel } from '../../design-system/primitives'
import { timestamp } from './domain'
import type { RecoveryReview } from './incidentRecovery'
import './investigation.css'

export function RecoveryChecks({ review, compact }: { review: RecoveryReview; compact?: boolean }) {
  const { ready, at, verified, services } = review
  return (
    <Panel className="ops-recovery" data-compact={compact} aria-label="Recovery checks">
      <div className="line">
        <strong>{ready ? 'Ready for closure review' : 'Hold closure'}</strong>
        <small className="end">
          {verified} of {services.length} verified
        </small>
      </div>
      {!compact && (
        <p>
          Each service needs two healthy trace samples from separate checks at least 30 seconds apart.
          Previously failing resources must also be healthy.
        </p>
      )}
      {services.map((service) => (
        <div key={service.id} className="line">
          <span className="clip">{service.name}</span>
          {!compact && (
            <small>
              {service.lastFailure
                ? 'Last failure · ' + timestamp(service.lastFailure)
                : service.exposureOnly
                  ? 'Exposure only'
                  : 'Reported service'}
            </small>
          )}
          <small className="end" data-status={service.status}>
            {service.status === 'No evidence' ? 'Awaiting evidence' : service.status}
          </small>
        </div>
      ))}
      <small>{at ? 'Last check · ' + timestamp(at) : 'Waiting for monitoring data'}</small>
    </Panel>
  )
}
