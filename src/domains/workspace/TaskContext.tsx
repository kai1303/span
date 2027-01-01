import { PullFeedStatus } from './PullFeedStatus'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { Anchor, Field, Input, Panel, Pill } from '../../design-system/primitives'
import type { Draft } from '../../editor/drafts'
import type { RecordItem } from '../../workspace'
import { timestamp } from '../operations/domain'
import { useEngineering } from './developmentSource'
import { CheckResults } from './CheckResults'
import { ciStatus, taskChanges, type Change } from './engineering'
import { conceptId } from './knowledgeMap'
import { example } from './repository'
import { active } from './domain'
import './task-context.css'

function Trace({ change, now }: { change: Change; now: number }) {
  const { key, flow, personal, activity, deployments } = change
  const merged = flow?.merged && flow.merged * 1000 <= now ? flow.merged * 1000 : undefined
  const review = activity?.decision ?? personal?.decision
  const github = flow ?? personal
  const reviewStatus =
    review === 'APPROVED'
      ? 'Approved'
      : review === 'CHANGES_REQUESTED'
        ? 'Changes requested'
        : review === 'REVIEW_REQUIRED'
          ? 'Approval needed'
          : flow?.approved && !flow.partial
            ? 'Approval recorded'
            : flow?.first
              ? 'Reviewed'
              : flow?.waiting
                ? 'Review requested'
                : 'No review evidence'
  return (
    <div className="ic-trace">
      <div className="line">
        <TwoToneIcon {...workspaceGlyphs['pull-requests']} size={16} />
        {!example && github ? (
          <Anchor
            href={'https://github.com/' + github.repo + '/pull/' + github.number}
            target="_blank"
            rel="noreferrer"
          >
            {key} ↗
          </Anchor>
        ) : (
          <strong>{key}</strong>
        )}
        {flow && (
          <Anchor
            className="quiet end"
            href={'#/knowledge?node=' + encodeURIComponent(conceptId('pull request', key))}
          >
            <TwoToneIcon {...workspaceGlyphs.knowledge} size="auto" /> Graph
          </Anchor>
        )}
      </div>
      {github ? (
        <>
          <span>{github.title}</span>
          <div className="line">
            <Pill>{merged ? 'Merged' : github.draft ? 'Draft' : 'Open'}</Pill>
            <small>{reviewStatus}</small>
            {!activity && <small>{ciStatus(change)}</small>}
          </div>
          <CheckResults change={change} />
          {merged && (
            <small className="line">
              <TwoToneIcon {...workspaceGlyphs.merge} size="auto" />
              {flow?.sha?.slice(0, 8) ?? 'Merged'} · {timestamp(merged)}
            </small>
          )}
          {deployments.map((row) => {
            const d = row.deployment!
            return (
              <Anchor key={row.id} className="line ic-deploy" href={'#/deployments/' + row.id}>
                <Pill tone={d.outcome === 'Deployed' ? 'positive' : 'negative'}>
                  {d.environment} · {d.outcome}
                </Pill>
                <small>
                  {row.title} · {timestamp(d.at)} ↗
                </small>
              </Anchor>
            )
          })}
          {!deployments.some((row) => row.deployment?.environment === 'Production') && (
            <small>
              {flow ? 'No matching production deployment.' : 'Enable Flow intelligence to match deployments.'}
            </small>
          )}
        </>
      ) : (
        <small>PR unavailable in the current GitHub sample.</small>
      )}
    </div>
  )
}

export function TaskContext({ draft, items }: { draft: Draft; items: RecordItem[] }) {
  const source = useEngineering()
  const { item, update, finish } = draft
  if (!source || item.kind !== 'issue' || item.status === 'Canceled') return null
  const changes = taskChanges(item, source.index)
  const refs = items.filter(
    (r) =>
      (r.kind === 'document' || r.kind === 'link') &&
      r.status !== 'Canceled' &&
      (r.sourceId === item.id || item.sourceId === r.id),
  )
  if (!active(item) && !changes.length && !refs.length) return null
  return (
    <Panel className="ic-context" aria-label="Work context">
      {active(item) && (
        <Field className="ic-next">
          <span>Next step</span>
          <Input
            maxLength={1000}
            placeholder="Where should you pick this up?"
            value={item.checkpoint?.note ?? ''}
            onBlur={() => void finish()}
            onChange={(e) => update({ checkpoint: { note: e.target.value, at: source.readClock() } })}
          />
        </Field>
      )}
      {refs.map((r) => (
        <Anchor className="quiet" key={r.id} href={'#/documents/' + r.id}>
          {r.title} ↗
        </Anchor>
      ))}
      {!!changes.length && (
        <div className="ic-context-traces">
          <h3>Delivery trace</h3>
          {source.syncIssue && (
            <small>
              <PullFeedStatus issue={source.syncIssue} />
            </small>
          )}
          {changes.map((change) => (
            <Trace key={change.key} change={change} now={source.now} />
          ))}
        </div>
      )}
      {!changes.length && active(item) && (
        <Anchor className="quiet" href="#/pull-requests">
          Link a task from Pull requests ↗
        </Anchor>
      )}
    </Panel>
  )
}
