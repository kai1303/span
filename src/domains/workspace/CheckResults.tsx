import { Anchor, Disclosure, Pill } from '../../design-system/primitives'
import { ciStatus, type Change } from './engineering'
import { example } from './repository'
import './task-context.css'

function tone(state: string) {
  if (['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(state))
    return 'negative'
  if (state === 'SUCCESS') return 'positive'
  if (['NEUTRAL', 'SKIPPED'].includes(state)) return 'neutral'
  return 'warning'
}

export function CheckResults({ change }: { change: Change }) {
  const activity = change.activity
  const pull = change.flow
  if (!activity || !pull) return null
  const checks = [...activity.checks].sort(
    (a, b) => Number(tone(b.state) === 'negative') - Number(tone(a.state) === 'negative'),
  )
  const failed = checks.find((c) => tone(c.state) === 'negative')
  return (
    <div className="ic-checks">
      <Disclosure label={'CI · ' + ciStatus(change) + (failed ? ' · ' + failed.name : '')}>
        <div className="line ic-check">
          <small>{activity.head ? 'PR head · ' + activity.head.slice(0, 8) : 'Head revision unknown'}</small>
          {!example && (
            <Anchor
              className="quiet"
              target="_blank"
              rel="noreferrer"
              href={'https://github.com/' + pull.repo + '/pull/' + pull.number + '/checks'}
            >
              Open checks ↗
            </Anchor>
          )}
        </div>
        {checks.map((check, i) => (
          <div key={i} className="line ic-check">
            <span>{check.name}</span>
            <Pill tone={tone(check.state)}>{check.state.replaceAll('_', ' ').toLowerCase()}</Pill>
          </div>
        ))}
        {activity.moreChecks && <small>Showing the first 30 checks. Open GitHub for the full list.</small>}
        {!checks.length && <small>No individual checks reported.</small>}
      </Disclosure>
    </div>
  )
}
