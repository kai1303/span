import { useEffect, useState } from 'react'
import { Button, Select } from '../../design-system'
import { LoadingIndicator } from '../../design-system/primitives'
import type { Config } from './automation'
import type { Source } from './syncReview'
import { loadWorkflowVersions } from './useAutomations'
import { restoreWorkflow, versionRows, type WorkflowVersion } from './workflowSnapshots'

type Props = {
  id: string
  draft: Config
  available: Source[]
  restore: (config: Config, number: number) => void
}

export function WorkflowVersions(props: Props) {
  const { id } = props
  const [versions, setVersions] = useState<WorkflowVersion[]>()
  const [error, fail] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    loadWorkflowVersions(id, signal).then(
      (data) => {
        if (!signal.aborted) setVersions(data)
      },
      (e) => {
        if (!signal.aborted) fail(e.message)
      },
    )
    return () => controller.abort()
  }, [id, attempt])

  return (
    <div role="region" aria-label="Workflow versions" className="auto-versions">
      <div className="line">
        <strong>Version history</strong>
        <small>Last 20 saved configurations</small>
      </div>
      {error ? (
        <div className="line" role="alert">
          {error}
          <Button
            variant="quiet"
            onClick={() => {
              fail('')
              retry(attempt + 1)
            }}
          >
            Retry
          </Button>
        </div>
      ) : versions ? (
        <Comparison {...props} versions={versions} />
      ) : (
        <LoadingIndicator block label="Loading versions" />
      )}
    </div>
  )
}

const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function Comparison({ draft, available, restore, versions }: Props & { versions: WorkflowVersion[] }) {
  const [from, selectFrom] = useState(() =>
    versions[1] && !versionRows(versions[0].config, draft).some((row) => row.changed) ? 1 : 0,
  )
  const [to, selectTo] = useState(-1)
  const [all, showAll] = useState(false)
  const version = versions[from]
  const options = versions.map((v, i) => ({
    value: String(i),
    label:
      'Version ' +
      v.number +
      (i === 0 ? ' · Latest' : '') +
      (v.at === null ? ' · Initial' : ' · ' + format.format(v.at * 1000)),
  }))
  const rows = versionRows(version.config, versions[to]?.config ?? draft)
  const changes = rows.filter((r) => r.changed)
  const next = restoreWorkflow(version.config, draft, available)
  const matches = !versionRows(version.config, draft).some((r) => r.changed)
  const canRestore = !matches && versionRows(next, draft).some((r) => r.changed)
  const removed = version.config.sources.length - next.sources.length
  return (
    <>
      <div className="auto-version-columns">
        <div>
          <small>Saved version</small>
          <Select
            label="Saved version"
            value={String(from)}
            options={options}
            onChange={(value) => selectFrom(Number(value))}
          />
        </div>
        <div>
          <small>Compare with</small>
          <Select
            label="Compare with"
            value={String(to)}
            options={[{ value: '-1', label: 'Current draft' }, ...options]}
            onChange={(value) => selectTo(Number(value))}
          />
        </div>
      </div>
      <div className="line auto-compare-actions">
        <strong>
          {changes.length === 0
            ? 'No differences'
            : changes.length + (changes.length === 1 ? ' changed field' : ' changed fields')}
        </strong>
        <Button variant="quiet" onClick={() => showAll(!all)}>
          {all ? 'Show changes only' : 'Show all fields'}
        </Button>
      </div>
      <div>
        {(all ? rows : changes).map((row) => (
          <div key={row.label} className="auto-version-row" data-changed={row.changed}>
            <small>
              {row.label}
              {all && row.changed ? ' · Changed' : ''}
            </small>
            <div className="auto-version-columns">
              <div>
                <small>Version {version.number}</small>
                {row.left}
              </div>
              <div>
                <small>{to === -1 ? 'Current draft' : 'Version ' + versions[to].number}</small>
                {row.right}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="line auto-compare-actions">
        <div>
          <strong>Restore version {version.number}</strong>
          <small>
            {canRestore
              ? 'Replaces the draft and pauses its schedule. You can undo before saving.'
              : matches
                ? 'This version matches your draft.'
                : 'Review permissions or enable the schedule in the editor to apply these changes.'}
          </small>
          {canRestore && !!removed && (
            <small>
              Review sources after restoring. {removed} {removed === 1 ? 'source needs' : 'sources need'}{' '}
              permission again.
            </small>
          )}
          {canRestore && version.config.calendarDetails && !next.calendarDetails && (
            <small>Calendar descriptions will stay off.</small>
          )}
        </div>
        <Button variant="primary" disabled={!canRestore} onClick={() => restore(next, version.number)}>
          Restore to draft
        </Button>
      </div>
    </>
  )
}
