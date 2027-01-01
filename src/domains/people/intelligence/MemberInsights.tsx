import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { useMemo, useState } from 'react'
import { MessageCircle, Star, Target, ClipboardCheck } from 'lucide-react'
import { LoadingIndicator, Button, Panel, Select, toast } from '../../../design-system/primitives'
import type { Drafts } from '../../../editor/drafts'
import type { DetailProps } from '../../contracts'
import { example } from '../../workspace/repository'
import { useDrilldown } from '../../insights/Drilldown'
import { memberInsights, pullSource } from './evidence'
import { teamActivity } from './contributions'
import { modes, type Mode } from './preparation'
import { Preparation } from './PreparationDialog'
import { useHistory } from './useHistory'
import { MemberTrend } from './MemberTrend'
import { Period, Sources, sampling } from './Sources'
import './intelligence.css'

export type MemberProps = DetailProps & { drafts: Drafts; now: Date }
export function MemberInsights(view: MemberProps) {
  const { items, item, now, today, open } = view
  const [days, set] = useState(30)
  const [mode, prepare] = useState<Mode>()
  const feed = useHistory(today)
  const { pulls, accounts } = feed
  const linked = !!item.githubId && accounts.has(item.githubId)
  const data = useMemo(() => memberInsights(items, item, pulls, now, days), [items, item, pulls, now, days])
  const { metrics, groups, current, previous, next } = data
  const { selection, select, close } = useDrilldown(current.from + ':' + item.githubId)
  const pick = (key: string) => (selection === key ? close() : select(key))
  const prior = selection.startsWith('previous:')
  const metric = metrics.find((m) => m.label === selection.replace(/^previous:/, ''))
  const group = groups.find((g) => g.label === selection)
  const activity = useMemo(() => teamActivity(items, pulls, current), [items, pulls, current])
  const repos = activity.repos.filter((r) => r.cells.some((c) => c.person.id === item.id && c.rows.length))
  const repo = repos.find((r) => r.repo === selection)
  const icons = [MessageCircle, ClipboardCheck, Target, Star]
  return (
    <div className="pi-view">
      <Period value={days} set={set} period={current} />
      <Panel className="pi-actions">
        <div className="line pi-tools">
          <h2>Prepare with evidence</h2>
          <small className="end">
            {next ? 'Next 1:1 · ' + next.start + ' · ' + next.time : 'No upcoming 1:1'}
          </small>
        </div>
        <div className="line pi-tools">
          {modes.map((m, i) => {
            const Icon = icons[i]
            return (
              <Button key={m} variant={i ? 'pill' : 'primary'} onClick={() => prepare(m)}>
                <Icon />
                {i ? m : 'Prepare 1:1'}
              </Button>
            )
          })}
        </div>
      </Panel>
      <MemberTrend key={days + ':' + item.githubId} data={data} linked={linked} view={view} />
      <Panel className="oo-section" aria-label="Activity comparison">
        <div className="line pi-tools">
          <h2>Activity</h2>
          <small>
            Compared with {previous.from} – {previous.through}
          </small>
        </div>
        <div className="pi-line">
          <small>Measure</small>
          <small>Previous</small>
          <small>Current</small>
          <small>Change</small>
        </div>
        {metrics.map((m) => {
          const current = m.count ?? m.rows.length,
            before = m.previous.count ?? m.previous.rows.length
          const missing = m.github && !linked
          const delta = current - before
          return (
            <div className="pi-line" key={m.label}>
              <span>{m.label}</span>
              {[true, false].map((prev) => {
                const key = (prev ? 'previous:' : '') + m.label
                const count = prev ? before : current
                return (
                  <Button
                    key={key}
                    aria-label={m.label + ', ' + (prev ? 'previous' : 'current')}
                    disabled={!count || missing}
                    aria-pressed={key === selection}
                    onClick={() => pick(key)}
                  >
                    {missing ? '—' : count}
                  </Button>
                )
              })}
              <small>{missing ? '—' : delta > 0 ? '+' + delta : delta}</small>
            </div>
          )
        })}
        {metric && (
          <Sources
            title={metric.label + ' · ' + (prior ? 'Previous' : 'Current')}
            rows={prior ? metric.previous.rows : metric.rows}
            {...{ open, close, example }}
          />
        )}
        <small>
          Only dated completions count. PR reviews use the review date on merged PRs. Authors supported counts
          distinct authors reviewed.{' '}
          {linked
            ? 'GitHub data is sampled.'
            : 'Link a GitHub account with observed history to see PR activity.'}
        </small>
      </Panel>
      <Panel className="oo-section">
        <h2>Work and growth today</h2>
        <div className="pi-grid">
          {groups.map((g) => (
            <Button
              key={g.label}
              disabled={!g.rows.length}
              aria-pressed={g === group}
              onClick={() => pick(g.label)}
            >
              <small>{g.label}</small>
              <strong>{g.rows.length}</strong>
            </Button>
          ))}
        </div>
        {group && <Sources title={group.label} rows={group.rows} {...{ open, close, example }} />}
      </Panel>
      <Mapping view={view} feed={feed} />
      {linked && (
        <Panel className="oo-section">
          <h2>Repository ownership</h2>
          <small>
            Share of observed merges, including unmapped authors. Use this to discuss backup coverage.
          </small>
          {!repos.length && <small>No merges by this author in the period.</small>}
          {repos.map((r) => {
            const n = r.cells.find((c) => c.person.id === item.id)!.rows.length
            return (
              <Button
                key={r.repo}
                className="line pi-repo"
                aria-pressed={repo === r}
                onClick={() => pick(r.repo)}
              >
                {r.repo}
                <small className="end">
                  {n} of {r.rows.length} · {Math.round((100 * n) / r.rows.length)}%
                  {r.authors === 1 ? ' · Sole observed author' : ''}
                </small>
              </Button>
            )
          })}
          {repo && (
            <Sources
              title={repo.repo + ' · All authors'}
              rows={repo.rows.map((pr) => pullSource(pr))}
              {...{ open, close, example }}
            />
          )}
        </Panel>
      )}
      {mode && (
        <Preparation mode={mode} github={linked} view={view} data={data} close={() => prepare(undefined)} />
      )}
    </div>
  )
}

function Mapping({ view, feed }: { view: MemberProps; feed: ReturnType<typeof useHistory> }) {
  const { item, items, drafts, go } = view
  const { accounts, enabled, status } = feed
  const [pending, set] = useState(false)
  const [error, warn] = useState('')
  const used = new Set(items.filter((r) => r.kind === 'person' && r.id !== item.id).map((r) => r.githubId))
  const options = [
    { label: 'Unlinked', value: '' },
    ...[...accounts.values()]
      .sort((a, b) => a.login.localeCompare(b.login))
      .map((a) => ({ value: a.id, label: '@' + a.login, disabled: used.has(a.id) })),
  ]
  if (item.githubId && !accounts.has(item.githubId))
    options.push({ value: item.githubId, label: 'Linked · no recent history', disabled: true })
  async function link(githubId: string) {
    set(true)
    warn('')
    const draft = drafts.forRecord(item)
    if (draft.error || !(await draft.finish())) {
      warn('Finish saving your profile before changing the GitHub account.')
      set(false)
      return
    }
    draft.update({ githubId })
    if (await draft.commit()) toast.success(githubId ? 'GitHub account linked' : 'GitHub account unlinked')
    else {
      const failed = drafts.forRecord(item)
      warn(failed.error || 'Could not save account.')
      failed.discard()
    }
    set(false)
  }
  return (
    <Panel className="oo-section">
      <div className="line pi-tools">
        <h2 className="line">
          <TwoToneIcon {...workspaceGlyphs['pull-requests']} size="auto" />
          GitHub identity
        </h2>
        {status ? <small>{status}</small> : <LoadingIndicator label="Loading GitHub" />}
        {!example && (
          <Button variant="quiet" className="end" onClick={() => go('integrations')}>
            Integrations
          </Button>
        )}
      </div>
      {(enabled || item.githubId) && (
        <div className="line pi-tools">
          <Select<string>
            label="GitHub account"
            value={item.githubId ?? ''}
            options={options}
            disabled={pending}
            onChange={link}
          />
          <small>{pending ? 'Saving…' : 'Each observed account can be linked to one member.'}</small>
        </div>
      )}
      {enabled && <small>{sampling}</small>}
      {error && <small role="alert">{error}</small>}
    </Panel>
  )
}
