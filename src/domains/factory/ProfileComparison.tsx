import { useState } from 'react'
import { motion } from 'motion/react'
import { Switcher, useControlMotion } from '../../design-system'
import { sessionAction } from './SessionAction'
import { MetricPanel } from './MetricPanel'
import { MetricRow, metricBar } from './MetricCharts'
import { profileMeasures, rankProfiles, type ProfileMeasure } from './profileMetrics'
import { metricLabel, type SessionMetric } from './metrics'

const measures = {
  'Work time': { kind: 'duration', color: '#6dd9e1', best: 'shortest average work time' },
  Tokens: { kind: 'tokens', color: '#aba3f9', best: 'lowest average token use per session' },
  'First pass': { kind: 'percent', color: '#66c8ad', best: 'highest first-pass rate' },
} as const
type Group = ReturnType<typeof rankProfiles>['ranked'][number]

function details(g: Group, measure: ProfileMeasure) {
  const count = g.sessions.length
  const sample =
    measure === 'First pass'
      ? `${g.first.passed} of ${g.measured} passed without repairs`
      : `${g.measured} with complete ${measure === 'Tokens' ? 'token' : 'time'} data`
  return `${g.label} · ${count} ${count === 1 ? 'session' : 'sessions'} · ${g.prs} ${g.prs === 1 ? 'PR' : 'PRs'} · ${sample}`
}

function insight(ranked: Group[], measure: ProfileMeasure) {
  const [best, next] = ranked
  if (best?.value == null) return 'No measured sessions for this comparison.'
  if (next?.value == null) return details(best, measure)
  const { best: label, kind } = measures[measure]
  const top = ranked.filter((g) => metricLabel(g.value, kind) === metricLabel(best.value, kind))
  if (top.length > 1) return `${top.length} profiles share the ${label} at ${metricLabel(best.value, kind)}.`
  return `${best.label} has the ${label}.`
}

export function ProfileComparison({
  rows,
  select,
}: {
  rows: SessionMetric[]
  select: (label: string, rows: SessionMetric[]) => void
}) {
  const [measure, setMeasure] = useState<ProfileMeasure>('Work time')
  const [hover, setHover] = useState<string>()
  const [focus, setFocus] = useState<string>()
  const { reduced, update } = useControlMotion()
  const { ranked, max } = rankProfiles(rows, measure)
  const { kind, color } = measures[measure]
  const active = ranked.find((g) => g.name === (hover ?? focus))
  const note = active ? details(active, measure) : insight(ranked, measure)
  return (
    <MetricPanel
      aria-label="Factory profile comparison"
      className="fm-profiles"
      heading={
        <>
          <h2>Factory profiles</h2>
          <Switcher
            label="Rank profiles by"
            options={profileMeasures}
            value={measure}
            onChange={setMeasure}
            fit
          />
        </>
      }
    >
      <div>
        {ranked.map((g) => {
          const display = metricLabel(g.value, kind)
          return (
            <motion.div
              key={g.name}
              layout={reduced ? false : 'position'}
              layoutDependency={measure}
              transition={{ duration: reduced ? 0 : 0.32, ease: [0.22, 1, 0.36, 1] }}
            >
              <MetricRow
                variant="quiet"
                className="fm-profile-row"
                aria-label={g.label + ', ' + measure + ', ' + (g.value == null ? 'No data' : display)}
                aria-description={details(g, measure)}
                onHoverStart={() => setHover(g.name)}
                onHoverEnd={() => setHover(undefined)}
                onFocus={() => setFocus(g.name)}
                onBlur={() => setFocus(undefined)}
                selection={() => sessionAction(select, g.label + ' · Factory profile', g.sessions)}
              >
                <span>{g.label}</span>
                {metricBar(measure, g.value, max, color, false, null)}
                <motion.strong key={measure} {...update}>
                  {display}
                </motion.strong>
              </MetricRow>
            </motion.div>
          )
        })}
      </div>
      <small className="fm-profile-note">
        <motion.span key={note} {...update}>
          {note}
        </motion.span>
      </small>
    </MetricPanel>
  )
}
