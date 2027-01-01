import { useId, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { reviewDimensions } from './reviewDimensions'
import { Button, Panel, useView, useViewMotion, EmptyState } from '../../design-system'
import type { SummaryProps } from '../contracts'
import { roadmap } from './roadmap'
import { axisFor } from './roadmapAxis'
import { reviewProject } from './review'
import { filterReviews } from './reviewFilters'
import { defaults, durations, RoadmapTools, type WindowName } from './RoadmapTools'
import { RoadmapHeader } from './RoadmapTrack'
import { RoadmapRow } from './RoadmapRow'
import './roadmap.css'

export function Roadmap({ items, today, open, create }: SummaryProps) {
  const panelId = useId()
  const [filters, update] = useState(defaults)
  const [{ range, offset }, setWindow] = useState<{ range: WindowName; offset: number }>({
    range: 'All dates',
    offset: 0,
  })
  const surface = useViewMotion(range + offset + filters.filter)
  const navigate = (range: WindowName, offset: number) => setWindow({ range, offset })
  const plan = useMemo(() => roadmap(items, today, durations[range], offset), [items, today, range, offset])
  const axis = useMemo(() => axisFor(plan), [plan])
  const reviews = useMemo(
    () => [...plan.lanes.map((l) => l.project), ...plan.undated].map((p) => reviewProject(p, items, today)),
    [plan, items, today],
  )
  const result = useMemo(
    () => filterReviews(reviews, items, filters.query, '', filters.health, filters.filter),
    [reviews, items, filters],
  )
  const view = useView(result.visible, reviewDimensions(reviews, today), {
    choices: reviews,
    groupable: false,
  })
  const visible = new Map(view.rows.map((r) => [r.project.id, r]))
  const rank = new Map(view.rows.map((r, i) => [r.project.id, i]))
  const scheduled = plan.lanes
    .filter((l) => visible.has(l.project.id))
    .sort((a, b) => rank.get(a.project.id)! - rank.get(b.project.id)!)
  const undated = plan.undated
    .filter((p) => visible.has(p.id))
    .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
  const noMatch = !view.rows.length && reviews.length > 0
  const windowed = range !== 'All dates'
  const shared = { items, open, axis, plan, today }
  return (
    <Panel className="dl-roadmap pr-review">
      <RoadmapTools
        {...{ filters, update, range, offset, navigate, panelId }}
        result={{
          ...filterReviews(view.match(reviews), items, filters.query, '', filters.health, filters.filter),
          visible: view.rows,
        }}
        total={reviews.length}
      />
      {view.tools}
      {view.wrap(
        <div ref={surface} role="tabpanel" aria-label={range} id={panelId}>
          <Panel className="pane rm-chart" data-record-group>
            <RoadmapHeader {...{ axis, plan }} />
            {scheduled.map((lane) => (
              <RoadmapRow key={lane.project.id} row={visible.get(lane.project.id)!} lane={lane} {...shared} />
            ))}
            {!scheduled.length && (
              <EmptyState variant="page">
                <TwoToneIcon {...workspaceGlyphs.roadmap} size="auto" />
                <h2>
                  {noMatch
                    ? 'No matching projects'
                    : windowed
                      ? 'No scheduled projects in this window'
                      : 'No scheduled projects'}
                </h2>
                {noMatch ? (
                  <Button
                    variant="pill"
                    onClick={() => {
                      view.reset()
                      update(defaults)
                    }}
                  >
                    <X />
                    Clear filters
                  </Button>
                ) : windowed ? (
                  <Button variant="pill" onClick={() => navigate('All dates', 0)}>
                    Show all dates
                  </Button>
                ) : (
                  <>
                    <small>Projects appear here when they have a start or target date.</small>
                    <Button variant="pill" onClick={() => create('project', { start: today })}>
                      New project
                    </Button>
                  </>
                )}
              </EmptyState>
            )}
          </Panel>
          {undated.length > 0 && (
            <div className="rm-undated" data-record-group>
              <h2>
                Unscheduled <small>{undated.length}</small>
              </h2>
              <Panel className="pane">
                {undated.map((project) => (
                  <RoadmapRow key={project.id} row={visible.get(project.id)!} {...shared} />
                ))}
              </Panel>
            </div>
          )}
        </div>,
      )}
    </Panel>
  )
}
