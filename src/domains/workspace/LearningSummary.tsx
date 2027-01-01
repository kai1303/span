import { Panel } from '../../design-system/primitives'
import { planLabel } from './learning'
import type { BriefingModel } from './home/useBriefing'

export function LearningSummary({ briefing }: { briefing: BriefingModel }) {
  const { preferences, calibration } = briefing
  const accuracy = calibration?.accuracy
  const totals = [...preferences.stats.values()]
  const n = totals.reduce((sum, s) => sum + s.approved + s.rejected, 0)
  return (
    <Panel aria-label="Personalization & accuracy" className="profile-learning">
      <h2>Personalization &amp; accuracy</h2>
      <small>
        {n} {n === 1 ? 'decision' : 'decisions'} · {calibration?.samples ?? 0} completed{' '}
        {calibration?.samples === 1 ? 'project' : 'projects'}
      </small>
      <strong>Suggestion ranking</strong>
      {totals.map((s) => (
        <p key={s.category + s.kind}>
          {s.category} · {planLabel(s.kind)}
          <br />
          <small>
            {s.approved} approved · {s.rejected} rejected · {s.resolved} resolved · {s.followup} need
            follow-up
          </small>
        </p>
      ))}
      <p>
        Span uses your last 120 decisions to rank suggestions. After three similar decisions, actions that
        resolved an issue can move up. Outcomes count twice as much as approvals or rejections. Canceling has
        no effect. Undo removes the feedback.
      </p>
      <strong>Forecast accuracy</strong>
      {accuracy ? (
        <>
          <dl className="learning-accuracy">
            <div>
              <dt>Average miss</dt>
              <dd>{accuracy.meanAbsoluteDays.toFixed(1)} days</dd>
            </div>
            <div>
              <dt>Within 2 days</dt>
              <dd>
                {accuracy.withinTwoDays} of {accuracy.count}
              </dd>
            </div>
            {accuracy.ranges > 0 && (
              <div>
                <dt>Inside range</dt>
                <dd>
                  {accuracy.inside} of {accuracy.ranges}
                </dd>
              </div>
            )}
          </dl>
          <p>
            Compared with the first estimate saved for each unchanged scope.{' '}
            {accuracy.radiusDays === undefined
              ? 'Ranges appear after ten scored forecasts.'
              : 'At least 80% of these forecasts were within ' +
                accuracy.radiusDays +
                ' days of delivery. Future results can fall outside that range.'}
          </p>
        </>
      ) : (
        <p>Waiting for a tracked project to finish.</p>
      )}
      <strong>Delivery estimates</strong>
      {!calibration ? (
        <p>No recent delivery data is available.</p>
      ) : (
        <p>
          {calibration.tracked} {calibration.tracked === 1 ? 'project' : 'projects'} being tracked.{' '}
          {calibration.samples < 5
            ? 'Waiting for five completed projects with a stable scope.'
            : calibration.baselineError === undefined
              ? 'Waiting for later completions to check the estimate.'
              : calibration.days
                ? 'Adjusted by ' +
                  calibration.days +
                  ' days. In a historical check, average error fell from ' +
                  calibration.baselineError?.toFixed(1) +
                  ' to ' +
                  calibration.adjustedError?.toFixed(1) +
                  ' days.'
                : 'The original estimate performed as well or better.'}
        </p>
      )}
    </Panel>
  )
}
