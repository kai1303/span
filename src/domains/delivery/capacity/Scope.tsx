import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { useMemo, useState } from 'react'
import { Plus, X, Pencil } from 'lucide-react'
import { Button, EmptyState, Panel, Select, Tooltip } from '../../../design-system/primitives'
import { effort, estimate, hours, type CapacityPlan, type Estimate, type Forecast } from './model'
import type { SummaryProps } from '../../contracts'
import { active } from '../policy'
import { suggestedFields, suggestions } from './suggestions'
import { EstimateDialog } from './EstimateDialog'

type Props = Pick<SummaryProps, 'items' | 'open'> & {
  exampleHistory?: Estimate[]
  plan: CapacityPlan
  data: Forecast
  update: (plan: CapacityPlan) => void
}
export function Scope({ items, open, plan, data, update, exampleHistory }: Props) {
  const suggest = useMemo(() => suggestions(items, exampleHistory), [items, exampleHistory])
  const [editing, edit] = useState<Estimate>()
  const [removed, stash] = useState(new Map<string, Estimate>())
  const records = new Map(items.map((r) => [r.id, r]))
  const names = new Map(data.members.map(({ person }) => [person.id, person.title]))
  const responsibilities = items.filter((r) => r.kind === 'delegation' && r.sourceId && active(r))
  const selected = new Set(plan.work.map((r) => r.id))
  const options = data.options
    .filter((r) => !selected.has(r.id))
    .map((r) => ({ value: r.id, label: r.title }))
  const add = (id: string) => {
    const row = removed.get(id) ?? estimate(records.get(id)!, plan.team)
    edit(row)
  }
  const remove = (row: Estimate) => {
    stash(new Map(removed).set(row.id, row))
    update({ ...plan, work: plan.work.filter((r) => r.id !== row.id) })
  }
  return (
    <Panel className="cap-scope">
      <div className="line cap-wrap">
        <h2>Planned work</h2>
        <small>{data.work.length}</small>
        <Select
          className="end"
          label="Add work"
          triggerIcon={<Plus />}
          value=""
          disabled={!options.length}
          options={options}
          onChange={add}
        />
      </div>
      <small>
        New scenarios start with tasks and commitments due in the next two weeks. Changing dates keeps the
        same scope.
      </small>
      {!data.work.length ? (
        <EmptyState variant="compact">Use Add work to include an open task or commitment.</EmptyState>
      ) : (
        <div className="cap-row cap-head">
          <span>Work item</span>
          <span>Workflow</span>
          <span>Human</span>
          <span>Agent</span>
          <span>Owner / reviewer</span>
        </div>
      )}
      {data.work.map((row) => {
        const item = records.get(row.id)!
        const delegated = row.mode === 'delegated'
        const glyph = delegated ? workspaceGlyphs.agent : workspaceGlyphs.code
        const cost = effort(row)
        const matches = cost.missing ? suggest(item) : {}
        const proposed = effort({ ...row, ...suggestedFields(row, matches) })
        return (
          <div key={row.id} className="cap-row">
            <Button className="cap-title" data-record-link={row.id} onClick={() => open(item)}>
              <span className="clip">{item.title}</span>
              <small className="clip">
                {records.get(item.projectId)?.title || (item.kind === 'issue' ? 'Task' : 'Commitment')} ·{' '}
                {item.target || 'Undated'}
              </small>
              {responsibilities
                .filter((r) => r.sourceId === item.id)
                .map((r) => (
                  <small className="clip" key={r.id}>
                    Delegation · {r.title} · {records.get(r.owner ?? '')?.title ?? 'Me'}
                  </small>
                ))}
            </Button>
            <Button className="line cap-flow" data-agent={delegated} onClick={() => edit(row)}>
              <TwoToneIcon {...glyph} size="auto" />
              {delegated ? 'Agent-led' : 'AI-assisted'}
            </Button>
            <span className="cap-cost">
              {cost.missing ? (
                !proposed.missing ? (
                  <Tooltip
                    variant="quiet"
                    aria-label={'Review suggested hours for ' + item.title}
                    hint="Suggested from completed work. Review before applying."
                    onClick={() => edit(row)}
                  >
                    ≈ {hours(proposed.work + proposed.review)}
                  </Tooltip>
                ) : (
                  <Button variant="quiet" onClick={() => edit(row)}>
                    {matches.delegated || matches.assisted ? 'Compare' : 'Estimate'}
                  </Button>
                )
              ) : (
                hours(cost.work + cost.review)
              )}
            </span>
            <span className="cap-runtime">{delegated && row.runtime ? hours(row.runtime) : '—'}</span>
            <span className="cap-owners">
              <span className="clip">{names.get(row.owner) ?? 'Unassigned'}</span>
              <small className="clip">
                {cost.review
                  ? (names.get(row.reviewer) ?? 'Unassigned') + ' · ' + hours(cost.review)
                  : delegated || row.review == null
                    ? 'Review not estimated'
                    : 'No review planned'}
              </small>
            </span>
            <div className="line cap-actions">
              <Tooltip
                variant="quiet"
                aria-label={'Estimate ' + item.title}
                hint="Compare estimates"
                onClick={() => edit(row)}
              >
                <Pencil />
              </Tooltip>
              <Tooltip
                variant="quiet"
                aria-label={'Remove ' + item.title + ' from scenario'}
                hint="Remove from scenario"
                onClick={() => remove(row)}
              >
                <X />
              </Tooltip>
            </div>
          </div>
        )
      })}
      {editing && records.has(editing.id) && (
        <EstimateDialog
          initial={editing}
          matches={suggest(records.get(editing.id)!)}
          previous={data.work.find((r) => r.id === editing.id)}
          title={records.get(editing.id)!.title}
          members={data.members}
          close={() => edit(undefined)}
          apply={(row) => {
            update({
              ...plan,
              work: selected.has(row.id)
                ? plan.work.map((r) => (r.id === row.id ? row : r))
                : [row, ...plan.work],
            })
            edit(undefined)
          }}
        />
      )}
    </Panel>
  )
}
