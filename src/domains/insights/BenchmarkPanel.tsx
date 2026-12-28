import { useMemo, useState } from 'react'
import { CircleHelp, ListFilter } from 'lucide-react'
import { Button, DataTable, MultiSelect, Panel, Popover, Select, Switcher } from '../../design-system'
import { dateKey, moveDay } from '../../design-system/dates'
import type { RecordItem } from '../../workspace'
import { shortDay } from './activitySeries'
import {
  benchmark,
  dimensions,
  measures,
  type Dimension,
  type Measure,
  type Reading,
  type Timings,
} from './benchmark'
import { Drilldown, useDrilldown } from './Drilldown'
import { elapsed } from './flowTypes'
import type { OverviewProps } from './Scorecard'
import './benchmark.css'

function display(metric: Measure, { value }: Reading) {
  if (value == null) return '—'
  if (metric === 'Tasks') return String(value)
  return metric === 'Cycle time' ? elapsed(value) : Number(value.toFixed(1)) + '%'
}

function detail({ rows, count, unknown }: Reading) {
  if (!rows.length) return 'No sample'
  if (count == null) return rows.length + (rows.length === 1 ? ' task' : ' tasks')
  return count + ' of ' + rows.length + (unknown ? ' · ' + unknown + ' unknown' : '')
}

export function BenchmarkPanel({ view, data, timings }: OverviewProps & { timings: Timings }) {
  const [dimension, groupBy] = useState<Dimension>('Projects')
  const [visible, show] = useState<string[]>([])
  const [mode, change] = useState(data.allocation.current.length ? 'Samples' : 'Previous')
  const [expanded, expand] = useState(false)
  const compare = mode === 'Previous'
  const { from, days } = view
  const { total, rows, category, reopens, cycles } = useMemo(
    () => benchmark(data, timings, dimension),
    [data, timings, dimension],
  )
  const { selection, select, close } = useDrilldown(JSON.stringify([dimension, visible, mode]))
  const available = compare ? rows : rows.filter((g) => g.current.Tasks.rows.length)
  const shown = available.filter((g) => !visible.length || visible.includes(g.id))
  const [groupId, metric, period] = selection
    ? (JSON.parse(selection) as [string, Measure, 'current' | 'previous'])
    : []
  const group = groupId === total.id ? total : rows.find((g) => g.id === groupId)
  const selected = group && metric && period && group[period][metric]
  const prior = shortDay(moveDay(from, -days)) + ' – ' + shortDay(moveDay(from, -1))
  function describe(row: RecordItem) {
    const day = dateKey(new Date(row.completedAt || row.updated))
    const link = data.alignment.evidence.get(row.id)!
    const due = row.target && row.completedAt ? (day <= row.target ? 'On time' : 'Late') : 'No dated deadline'
    const alignment = data.alignment.groups.find((g) => g.key === link.key)!.label
    const info = {
      Tasks: category.get(row.id),
      'Cycle time': elapsed(cycles.get(row.id)),
      'On time': due + ' · Due ' + row.target,
      Repairs: category.get(row.id),
      'On roadmap': alignment + ' · ' + link.reason,
      Reopened: reopens.get(row.id) + ' reopens',
    }
    return [metric && info[metric], (row.completedAt ? 'Completed ' : 'Updated ') + day].join(' · ')
  }

  function cell(g: typeof total, key: Measure, when: 'current' | 'previous') {
    const id = JSON.stringify([g.id, key, when])
    const reading = g[when][key]
    const value = display(key, reading)
    const previous = when === 'previous'
    const sample = detail(reading)
    const tint = reading.count != null && reading.value != null ? 3 + reading.value * 0.16 : 0
    return (
      <Button
        className={previous ? 'bm-prior' : 'bm-value'}
        aria-label={[g.label, key, previous ? 'Previous' : 'Current', value, sample].join(', ')}
        aria-pressed={selection === id}
        disabled={!reading.rows.length}
        style={
          tint && !previous
            ? { backgroundColor: 'color-mix(in srgb, var(--link) ' + tint + '%, transparent)' }
            : undefined
        }
        onClick={() => (selection === id ? close() : select(id))}
      >
        <span>
          {previous ? 'vs ' : ''}
          {value}
        </span>
        {!compare && key !== 'Tasks' && !!reading.rows.length && (
          <small>
            {reading.unknown === reading.rows.length
              ? 'Unknown'
              : reading.count != null
                ? reading.count + ' / ' + reading.rows.length
                : sample}
          </small>
        )}
      </Button>
    )
  }

  return (
    <Panel className="pane ins-panel bm-panel" aria-label="Benchmarking">
      <div className="line ins-head">
        <h2>Benchmarking</h2>
        <Popover label="How benchmarks work" className="quiet" trigger={<CircleHelp />}>
          {() => (
            <div className="ia-help">
              <h2>Internal benchmarks</h2>
              <p>
                The baseline includes every completed task matching the date, owner and project filters.
                Choosing groups leaves this baseline unchanged. Each task counts once, regardless of size.
              </p>
              <p>
                Cycle time is the median from the first In Progress event to completion. On time uses only
                tasks with a deadline and completion date.
              </p>
              <p>
                Repairs include bug fixes and incidents. On roadmap uses linked objectives or explicit labels.
                Unknowns stay in both totals. Reopened counts timed tasks reopened at least once. When every
                task is unknown for a metric, its percentage stays blank.
              </p>
              <p>
                Stronger shading means a higher percentage. Select a value for evidence. Both periods use
                current labels and links.
              </p>
            </div>
          )}
        </Popover>
        <Switcher
          fit
          className="end"
          label="Benchmark groups"
          options={[...dimensions]}
          value={dimension}
          onChange={(next) => {
            groupBy(next as Dimension)
            show([])
            expand(false)
          }}
        />
      </div>
      {!rows.length ? (
        <small>No completed tasks in either period. Try another range or filter.</small>
      ) : (
        <>
          <div className="line bm-controls">
            <MultiSelect
              disabled={!available.length}
              label="Choose groups"
              icon={<ListFilter />}
              options={available.map((g) => ({ value: g.id, label: g.label }))}
              value={visible}
              onChange={show}
            />
            {!!visible.length && (
              <Button variant="quiet" onClick={() => show([])}>
                Show all
              </Button>
            )}
            <Select
              label="Benchmark detail"
              value={mode}
              onChange={(next) => {
                if (next === 'Samples')
                  show(visible.filter((id) => rows.some((g) => g.id === id && g.current.Tasks.rows.length)))
                change(next)
              }}
              options={[
                { value: 'Samples', label: 'Sample sizes' },
                { value: 'Previous', label: 'Previous period' },
              ]}
            />
            {compare && <small className="end">vs {prior}</small>}
          </div>
          <div className="bm-scroll" data-expanded={expanded}>
            <DataTable label="Delivery benchmarks" columns={[dimension, ...measures]}>
              {[total, ...shown].map((g) => (
                <tr key={g.id}>
                  <th scope="row">{g.label}</th>
                  {measures.map((key) => (
                    <td key={key} data-label={key}>
                      <div className="bm-pair">
                        {cell(g, key, 'current')}
                        {compare && cell(g, key, 'previous')}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </DataTable>
          </div>
          {shown.length > 2 && (
            <Button
              className="bm-more"
              variant="quiet"
              aria-expanded={expanded}
              onClick={() => {
                expand(!expanded)
                if (selection) close()
              }}
            >
              {expanded ? 'Show fewer groups' : 'Show all ' + shown.length + ' groups'}
            </Button>
          )}
          <Drilldown
            view={view}
            inline
            close={close}
            title={selected && [group.label, metric, period === 'previous' ? prior : 'Current'].join(' · ')}
            countLabel={selected && detail(selected)}
            rows={selected?.rows ?? []}
            describe={describe}
          />
        </>
      )}
    </Panel>
  )
}
