import { PullFeedStatus } from '../PullFeedStatus'
import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { LockKeyhole, Plus, ArrowUpRight } from 'lucide-react'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import {
  Anchor,
  Button,
  EmptyState,
  Panel,
  Pill,
  Select,
  ViewTabs,
  SpanLoading,
  useControlMotion,
} from '../../../design-system'
import { moveDay } from '../../../design-system/dates'
import type { SummaryProps } from '../../contracts'
import { example, impactEntries } from '../repository'
import { useEngineering } from '../developmentSource'
import { AssessmentView } from './AssessmentView'
import { blank, newEntry, suggestions, type Impact, type WriteImpact } from './model'
import { ImpactEditor } from './ImpactEditor'
import { FocusView } from './FocusView'
import './impact.css'

type Props = Pick<SummaryProps, 'items' | 'go' | 'today'> & {
  write: WriteImpact
  view?: string
  now: number
  revision: number
}
const tabs = [
  { key: 'journal', label: 'Journal' },
  { key: 'growth', label: 'Growth' },
  { key: 'assessment', label: 'Self-assessment' },
  { key: 'focus', label: 'Focus' },
]

export function ImpactPage({ items, go, today, write, view, revision, now }: Props) {
  const tab = tabs.find((t) => t.key === view)?.key ?? 'journal'
  const { update } = useControlMotion()
  const [data, load] = useState<{ revision: number; rows: Impact[] }>()
  const [error, fail] = useState('')
  const [retry, refresh] = useState(0)
  const [draft, set] = useState<{ initial: Impact; exists: boolean; revision: number }>()
  const [period, choose] = useState('30')
  const [offset, move] = useState(0)
  const [limit, more] = useState(8)
  const source = useEngineering()
  useEffect(() => {
    let active = true
    fail('')
    impactEntries().then(
      (next) => {
        if (active) load(next)
      },
      (e) => {
        if (active) fail(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [revision, retry])
  const rows = data?.rows ?? []
  const edit = (initial: Impact) => {
    if (!data) return
    set({ initial, exists: rows.some((r) => r.id === initial.id), revision: data.revision })
  }
  const evidence = suggestions(items, source?.index ?? new Map(), now, example)
  const start =
    period === 'all'
      ? [...rows, ...evidence].reduce((earliest, r) => (r.date < earliest ? r.date : earliest), today)
      : moveDay(today, 1 - Number(period))
  const newest = (a: Impact, b: Impact) => b.date.localeCompare(a.date)
  const entries = rows.filter((r) => r.kind === 'entry').sort(newest)
  const saved = new Set(entries.map((r) => r.source))
  const selected = entries.filter((r) => r.date >= start && r.date <= today)
  const goals = rows.filter((r) => r.kind === 'goal').sort((a, b) => a.date.localeCompare(b.date))
  const assessments = rows.filter((r) => r.kind === 'assessment').sort(newest)
  const bySource = new Map(evidence.map((e) => [e.source, e]))
  const available = evidence.filter((e) => !saved.has(e.source) && e.date >= start && e.date <= today)
  const periodPicker = (
    <Select
      label="Evidence period"
      value={period}
      onChange={(v) => {
        choose(v)
        more(8)
      }}
      options={[
        ...['7', '30', '90', '180', '365'].map((value) => ({ value, label: 'Last ' + value + ' days' })),
        { value: 'all', label: 'All time' },
      ]}
    />
  )
  const openSource = (key: string) => {
    const e = bySource.get(key)
    if (!e) return <small>{key.split(':')[1]} · Source outside the current sample</small>
    return e.href ? (
      <Anchor
        className="impact-ref"
        href={e.href}
        target={e.href.startsWith('https:') ? '_blank' : undefined}
        rel="noreferrer"
      >
        {e.detail} <ArrowUpRight />
      </Anchor>
    ) : (
      <small>{e.detail}</small>
    )
  }
  return (
    <div className="impact impact-stack">
      <div className="line impact-tabs">
        <ViewTabs
          label="My progress views"
          value={tab}
          tabs={tabs}
          onChange={(t) => go(t === 'journal' ? 'impact' : 'impact?view=' + t)}
        />
        <small className="line end">
          <LockKeyhole /> {example ? 'Example workspace' : 'Local to this IC workspace'}
        </small>
      </div>
      {error ? (
        <div role="alert">
          {error}{' '}
          <Button variant="pill" onClick={() => refresh(retry + 1)}>
            Retry
          </Button>
        </div>
      ) : !data || data.revision !== revision ? (
        data && data.revision > revision ? (
          <small role="status">Workspace changed. Reload to see the latest entries.</small>
        ) : (
          <SpanLoading label="Loading My progress" />
        )
      ) : (
        <motion.div key={tab} {...update} className="impact-stack">
          {tab === 'journal' && (
            <>
              <div className="line">
                <h2>Work journal</h2>
                <div className="line end">
                  {periodPicker}
                  <Button variant="primary" onClick={() => edit(newEntry(today))}>
                    <Plus /> New entry
                  </Button>
                </div>
              </div>
              <div className="impact-columns">
                <Panel className="impact-stack">
                  <h3>Saved outcomes · {selected.length}</h3>
                  {!selected.length ? (
                    <EmptyState>
                      <TwoToneIcon {...workspaceGlyphs.impact} size="auto" />
                      <strong>What changed because of your work?</strong>
                      <span>
                        Choose evidence or add an entry for work like mentoring, debugging or teaching.
                      </span>
                    </EmptyState>
                  ) : (
                    <Panel className="pane impact-list">
                      {selected.map((e) => (
                        <div key={e.id} className="impact-record">
                          <div className="line">
                            <Pill>{e.category}</Pill>
                            <small>{e.date}</small>
                            <Button
                              variant="quiet"
                              className="end"
                              aria-label={'Edit ' + e.title}
                              onClick={() => edit(e)}
                            >
                              Edit
                            </Button>
                          </div>
                          <strong>{e.title}</strong>
                          {e.note && <p>{e.note}</p>}
                          {e.source && openSource(e.source)}
                          {e.goalId && (
                            <Anchor className="impact-ref" href="#/impact?view=growth">
                              Goal · {goals.find((g) => g.id === e.goalId)?.title}
                            </Anchor>
                          )}
                        </div>
                      ))}
                    </Panel>
                  )}
                </Panel>
                <Panel className="impact-stack">
                  <h3>Suggested evidence · {available.length}</h3>
                  <small>Choose what you contributed. Only saved entries feed your assessment.</small>
                  {available.length ? (
                    <Panel className="pane impact-list">
                      {available.slice(0, limit).map((e) => (
                        <div className="impact-suggestion" key={e.source}>
                          <div>
                            <strong>{e.title}</strong>
                            <div className="line">
                              <small>{e.date}</small>
                              {openSource(e.source)}
                            </div>
                          </div>
                          <Button
                            variant="pill"
                            aria-label={'Save evidence for ' + e.title}
                            onClick={() => edit(newEntry(today, e))}
                          >
                            <Plus /> Add
                          </Button>
                        </div>
                      ))}
                    </Panel>
                  ) : (
                    <EmptyState variant="compact">No new evidence in this period.</EmptyState>
                  )}
                  {available.length > limit && (
                    <Button variant="quiet" onClick={() => more(limit + 12)}>
                      Show more evidence
                    </Button>
                  )}
                  {!example && (
                    <small>
                      {source?.syncIssue ? (
                        <PullFeedStatus issue={source.syncIssue} />
                      ) : !source?.feed.data?.selection?.engineering ? (
                        'Enable CI checks and my review activity for GitHub suggestions.'
                      ) : (
                        'GitHub suggestions cover the current sync sample.'
                      )}{' '}
                      <Anchor href="#/integrations">Integrations ↗</Anchor>
                    </small>
                  )}
                </Panel>
              </div>
            </>
          )}
          {tab === 'growth' && (
            <>
              <div className="line">
                <h2>Growth goals</h2>
                <Button
                  className="end"
                  variant="primary"
                  onClick={() =>
                    edit({
                      ...blank(moveDay(today, 90)),
                      kind: 'goal',
                      title: '',
                      feedback: '',
                      stage: 'Planned',
                    })
                  }
                >
                  <Plus /> New goal
                </Button>
              </div>
              <small>
                Define a skill and the evidence you need to demonstrate it. Private feedback stays in the goal
                editor.
              </small>
              {!goals.length && (
                <EmptyState>Set a goal, then link journal entries to track your progress.</EmptyState>
              )}
              {goals.map((g) => {
                const linked = entries.filter((e) => e.goalId === g.id)
                return (
                  <Panel key={g.id} className="pane impact-record">
                    <div className="line">
                      <Pill tone={g.stage === 'Demonstrated' ? 'positive' : 'neutral'}>{g.stage}</Pill>
                      <small>Target · {g.date}</small>
                      <Button className="end" variant="pill" onClick={() => edit(g)}>
                        Edit goal
                      </Button>
                    </div>
                    <strong>{g.title}</strong>
                    <p>{g.note}</p>
                    <div className="line">
                      <h3>Evidence · {linked.length}</h3>
                      <Button variant="quiet" onClick={() => edit(newEntry(today, undefined, g.id))}>
                        <Plus /> Add evidence
                      </Button>
                    </div>
                    {linked.map((e) => (
                      <Button key={e.id} className="impact-ref" onClick={() => edit(e)}>
                        {e.date} · {e.title}
                      </Button>
                    ))}
                  </Panel>
                )
              })}
            </>
          )}
          {tab === 'assessment' && (
            <AssessmentView
              entries={selected}
              {...{ start, today, goals, assessments, periodPicker, edit }}
            />
          )}
          {tab === 'focus' && (
            <FocusView
              offset={offset}
              move={move}
              items={items}
              today={today}
              logs={rows.filter((r) => r.kind === 'focus')}
              edit={edit}
            />
          )}
        </motion.div>
      )}
      {draft && (
        <ImpactEditor {...draft} goals={goals} today={today} write={write} close={() => set(undefined)} />
      )}
    </div>
  )
}
