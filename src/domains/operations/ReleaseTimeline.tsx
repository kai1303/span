import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { ArrowUpRight } from 'lucide-react'
import { Anchor, Button, Panel } from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import type { SummaryProps } from '../contracts'
import { ref, type RepoPull } from '../insights/flowTypes'
import { useFlowSource } from '../insights/useFlowSource'
import { example } from '../workspace/repository'
import { repositoryName } from '../workspace/github'
import { syncDate } from '../workspace/githubClient'
import type { Catalog, Release } from './catalog'
import { timestamp } from './domain'
import { traceEligibility, traceRelease, type ReleaseTrace } from './releaseTrace'
import { releaseTimeline } from './timeline'

const icons = {
  commit: <TwoToneIcon {...workspaceGlyphs.commit} size={16} />,
  merge: <TwoToneIcon {...workspaceGlyphs.merge} size={16} />,
  release: <TwoToneIcon {...workspaceGlyphs.deployments} size={16} />,
  incident: <TwoToneIcon {...workspaceGlyphs.incidents} size={16} />,
  fix: <TwoToneIcon {...workspaceGlyphs.fix} size={16} />,
  restore: <TwoToneIcon {...workspaceGlyphs.completed} size={16} />,
}

type Props = Pick<SummaryProps, 'items' | 'open'> & { row: Release; service: RecordItem; c: Catalog }

function Merge({ pull }: { pull: RepoPull }) {
  const base = 'https://github.com/' + pull.repo
  const label = ref(pull) + ' · ' + pull.title
  const sha = pull.sha && /^[a-f0-9]{7,40}$/i.test(pull.sha) ? pull.sha : undefined
  if (example) return <span>{label}</span>
  return (
    <>
      <Anchor href={base + '/pull/' + pull.number} target="_blank" rel="noreferrer">
        {label} <ArrowUpRight />
      </Anchor>
      {sha && (
        <Anchor
          href={base + '/commit/' + sha}
          target="_blank"
          rel="noreferrer"
          aria-label={'Merge commit ' + sha}
        >
          <code>{sha.slice(0, 9)}</code> <ArrowUpRight />
        </Anchor>
      )}
    </>
  )
}

function Timeline({
  row,
  c,
  open,
  trace,
  source,
}: Pick<Props, 'row' | 'c' | 'open'> & { trace: ReleaseTrace; source?: string }) {
  const { pull, tasks, gap } = trace
  return (
    <Panel className="ops-block release-timeline" aria-label="Release timeline">
      <div className="line ops-line">
        <h2>Release timeline</h2>
        {source && <small className="end">{source}</small>}
      </div>
      {tasks.length > 0 && (
        <div className="line ops-line release-tasks">
          <strong>Linked tasks</strong>
          {tasks.map((task) => (
            <Button variant="pill" key={task.id} onClick={() => open(task)}>
              {task.title}
            </Button>
          ))}
        </div>
      )}
      <ol>
        {releaseTimeline(row, c, pull).map(({ at, kind, label, note, record }) => (
          <li key={[at, kind, label, record?.id].join('/')} data-kind={kind}>
            {icons[kind]}
            <div>
              <strong>{label}</strong>
              {kind === 'merge' && pull && <Merge pull={pull} />}
              {record && (
                <Button variant="quiet" onClick={() => open(record)}>
                  {record.title}
                </Button>
              )}
              {note && <span>{note}</span>}
            </div>
            <time dateTime={new Date(at).toISOString()}>{timestamp(at)}</time>
          </li>
        ))}
      </ol>
      {gap && <small role="status">{gap}</small>}
    </Panel>
  )
}

function SyncedTimeline(props: Props) {
  const { items, c, row, service } = props
  const { feed, enabled, stale, input, selected } = useFlowSource(items, c.now)
  const { data, offline } = feed
  const repo = repositoryName(service.service?.repository ?? '')
  function getTrace(): ReleaseTrace {
    if (!example) {
      if (!data)
        return {
          tasks: [],
          gap: offline ? 'GitHub sample unavailable.' : 'Checking the local GitHub sample…',
        }
      if (!enabled)
        return { tasks: [], gap: 'Enable GitHub Flow intelligence for Insights to see linked PRs and tasks.' }
      if (!selected.has(repo.toLowerCase()))
        return { tasks: [], gap: 'Select ' + repo + ' in the GitHub integration to trace this release.' }
      if (!data.synced)
        return { tasks: [], gap: 'No GitHub sample yet. Sync the repository in Integrations.' }
    }
    return traceRelease(row, service, items, input.pulls, c.now)
  }
  const source = example
    ? 'Example · GitHub'
    : enabled && data?.synced
      ? (stale ? 'Outdated sample · ' : 'GitHub · ') + syncDate(data.synced)
      : undefined
  return <Timeline {...props} trace={getTrace()} source={source} />
}

export function ReleaseTimeline(props: Props) {
  const gap = traceEligibility(props.row, props.service, props.c.now)
  return gap ? <Timeline {...props} trace={{ tasks: [], gap }} /> : <SyncedTimeline {...props} />
}
