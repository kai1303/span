import { Button, Panel, Donut3D, ProgressBar } from '../../../design-system'
import { attainment, projectScores, type Reading } from './model'

type Props = {
  rows: Reading[]
  project: string
  status: string
  filter: (field: 'status' | 'project', val: string) => void
}

export function Targets({ rows, project, status, filter }: Props) {
  const scores = projectScores(rows)
  const { met, tracked, counts, percent } = attainment(rows)
  return (
    <>
      {scores.length > 1 && (
        <Panel className="pane ins-panel">
          <div className="line ins-head">
            <h2>Performance by project</h2>
            <small className="end">Targets met</small>
          </div>
          <div className="im-projects">
            {scores.map((s) => (
              <Button
                key={s.id}
                className="im-project"
                aria-pressed={project === s.id}
                onClick={() => filter('project', s.id)}
              >
                <span className="clip">{s.name}</span>
                {s.percent != null ? (
                  <>
                    <ProgressBar label={s.name} value={s.percent} />
                    <small>
                      {s.met} / {s.tracked}
                    </small>
                    <span>{s.percent}%</span>
                  </>
                ) : (
                  <small className="im-no-score">No measured targets</small>
                )}
              </Button>
            ))}
          </div>
        </Panel>
      )}
      <Panel className="pane ins-panel im-attainment">
        <div className="line ins-head">
          <h2>Target attainment</h2>
          <small className="end">{percent != null ? percent + '% met' : 'No measured targets'}</small>
        </div>
        <Donut3D
          label="Metrics by target status"
          data={counts}
          selected={status}
          onSelect={(label) => filter('status', status === label ? '' : label)}
        />
        <small>
          {tracked
            ? met + ' of ' + tracked + ' measured targets met'
            : 'Set a target and record a value to measure progress.'}
        </small>
      </Panel>
    </>
  )
}
