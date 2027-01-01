import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Anchor, Button, Pill, Select } from '../../design-system'
import { duration } from './github'
import { syncDate } from './githubClient'
import { example } from './repository'
import { conceptId } from './knowledgeMap'
import { CheckResults } from './CheckResults'
import { useDevelopment, useEngineering } from './developmentSource'
import { followUp, pullStatus, type Pull } from './personalPulls'
import type { usePersonalWork } from './usePersonalWork'
import type { PullView } from './PullRequests'

type Work = ReturnType<typeof usePersonalWork>
export function PullRow({ pr, work, view }: { pr: Pull; work: Work; view: PullView }) {
  const [saving, setSaving] = useState(false)
  const status = pullStatus(pr)
  const key = pr.key.toLowerCase()
  const tasks = view.items.filter((r) => r.kind === 'issue' && r.status !== 'Canceled')
  const linked = tasks.filter((r) => r.labels?.some((label) => label.trim().toLowerCase() === key))
  const available = tasks.filter(
    (r) => r.status !== 'Completed' && !linked.includes(r) && (r.labels?.length ?? 0) < 50,
  )
  const graph = useDevelopment()
  const change = useEngineering()?.index.get(key)
  const trace =
    linked.length > 0 &&
    graph?.pulls.some((p) => p.repo.toLowerCase() === pr.repo.toLowerCase() && p.number === pr.number)
  const tracked = work.tracked.get(key)
  async function link(id: string) {
    const task = available.find((r) => r.id === id)
    if (!task || saving) return
    setSaving(true)
    try {
      await view.save({ ...task, labels: [...(task.labels ?? []), pr.key] })
    } catch {
      /* The shared save action reports errors and preserves the current record. */
    } finally {
      setSaving(false)
    }
  }
  const review =
    pr.decision === 'CHANGES_REQUESTED'
      ? 'Changes requested'
      : pr.decision === 'APPROVED'
        ? 'Approved'
        : pr.requests
          ? pr.requests + ' pending review' + (pr.requests === 1 ? '' : 's')
          : pr.decision === 'REVIEW_REQUIRED'
            ? 'Approval needed'
            : 'No review decision'
  const checks =
    pr.checks === 'SUCCESS'
      ? 'Checks passed'
      : pr.checks === 'ERROR' || pr.checks === 'FAILURE'
        ? 'Checks failed'
        : pr.checks
          ? 'Checks pending'
          : 'No checks reported'
  const age = pr.mine
    ? 'Updated ' + syncDate(pr.updated)
    : pr.requestedAt && pr.requestedAt * 1000 <= view.now
      ? 'Requested ' + duration(view.now / 1000 - pr.requestedAt) + ' ago'
      : 'Request time unknown'
  return (
    <div className="pq-row">
      <div className="pq-main">
        <div className="line pq-title">
          <TwoToneIcon {...workspaceGlyphs['pull-requests']} size={16} />
          {example ? (
            <strong>{pr.title}</strong>
          ) : (
            <Anchor
              target="_blank"
              rel="noreferrer"
              href={'https://github.com/' + pr.repo + '/pull/' + pr.number}
            >
              {pr.title} <ArrowUpRight />
            </Anchor>
          )}
        </div>
        <small>
          {pr.key} · {pr.mine ? 'You' : pr.author ? '@' + pr.author : 'Unknown author'} · {age}
        </small>
        <div className="line pq-states">
          <Pill
            tone={
              status === 'Ready to merge'
                ? 'positive'
                : ['Checks failed', 'Conflicts', 'Changes requested'].includes(status)
                  ? 'negative'
                  : status === 'Draft'
                    ? 'neutral'
                    : 'warning'
            }
          >
            {status}
          </Pill>
          {checks !== status && <small>{checks}</small>}
          {review !== status && <small>{review}</small>}
        </div>
        {change && <CheckResults change={change} />}
        {linked.map((task) => (
          <Button key={task.id} variant="quiet" className="pq-task" onClick={() => view.open(task)}>
            <TwoToneIcon {...workspaceGlyphs.link} size={14} />
            <span className="clip">{task.title}</span>
          </Button>
        ))}
      </div>
      <div className="line pq-actions">
        {trace && (
          <Anchor
            className="quiet"
            href={'#/knowledge?node=' + encodeURIComponent(conceptId('pull request', pr.key))}
          >
            <TwoToneIcon {...workspaceGlyphs.knowledge} size="auto" /> Graph
          </Anchor>
        )}
        {pr.key.length > 100 ? (
          <small>PR reference exceeds 100 characters</small>
        ) : (
          !!available.length && (
            <Select
              label={'Link task to ' + pr.key}
              triggerLabel={saving ? 'Saving…' : 'Link task'}
              value=""
              disabled={saving}
              options={available.map((t) => ({ label: t.title, value: t.id }))}
              onChange={link}
            />
          )
        )}
        {!tracked && (
          <Button variant="pill" onClick={() => view.create('issue', followUp(view.today, pr))}>
            Follow up
          </Button>
        )}
      </div>
    </div>
  )
}
