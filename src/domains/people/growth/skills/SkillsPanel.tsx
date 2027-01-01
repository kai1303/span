import { TwoToneIcon } from '../../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { ArrowRight, GitCompareArrows, Pencil, Plus, X } from 'lucide-react'
import { Button, Panel, Select, Switcher } from '../../../../design-system/primitives'
import { RadarChart } from '../../../../design-system/RadarChart'
import { useRadarFocus } from '../../../../design-system/useRadarFocus'
import type { ViewProps } from '../types'
import { availablePeriods, period, type Review } from './assessment'
import { comparisonQuarters, type Perspective, type Quarters } from './comparison'
import { skills } from './rubric'
import { AssessmentDialog } from './AssessmentDialog'
import { SkillRatings } from './SkillRatings'
import { SkillEvidence } from './SkillEvidence'
import { example } from '../../../workspace/repository'
import { AssessmentRequests } from './AssessmentRequests'
import type { Invitation } from './invitations'
import './skills.css'

type Props = Pick<ViewProps, 'person' | 'items' | 'today' | 'open' | 'drafts'>

export function SkillsPanel(props: Props) {
  const { person, today, items, open } = props
  const history = person.skillReviews ?? []
  const [quarter, select] = useState<string>()
  const [pair, compare] = useState<Quarters>()
  const [perspective, setPerspective] = useState<Perspective>('manager')
  const [pending, update] = useState<Invitation[]>([])
  const [editor, edit] = useState<{ review?: Review; start: number; requested?: string }>()
  const focus = useRadarFocus(skills.length, true)
  const selected = history.find((r) => r.quarter === quarter) ?? history[0]
  const earlier = history.find((r) => r.quarter === pair?.earlier)
  const later = history.find((r) => r.quarter === pair?.later)
  const comparing = earlier && later
  const review = comparing ? later : selected
  const options = history.map(({ quarter: value }) => ({ value, label: period(value) }))

  function changeReview(next: string) {
    if (next !== selected?.quarter) focus.clear()
    select(next)
  }

  function changePair(next?: Quarters) {
    focus.clear()
    compare(next)
  }

  return (
    <Panel className="oo-section skill-panel" onKeyDown={focus.escape}>
      <div className="line">
        <h2 className="line">
          <TwoToneIcon {...workspaceGlyphs.teamInsights} size="auto" /> Rating comparison
        </h2>
        {comparing ? (
          <>
            <div className="line skill-periods">
              <Select
                label="Earlier quarter"
                value={earlier.quarter}
                options={options.filter((o) => o.value < later.quarter)}
                onChange={(value) => changePair({ earlier: value, later: later.quarter })}
              />
              <ArrowRight aria-hidden />
              <Select
                label="Later quarter"
                value={later.quarter}
                options={options.filter((o) => o.value > earlier.quarter)}
                onChange={(value) => changePair({ earlier: earlier.quarter, later: value })}
              />
            </div>
            <Switcher<Perspective>
              fit
              label="Rating perspective"
              options={['manager', 'self']}
              optionLabel={(v) => (v === 'manager' ? 'Manager' : 'Self')}
              value={perspective}
              onChange={setPerspective}
            />
            <Button className="end" variant="quiet" onClick={() => changePair()}>
              <X /> Close comparison
            </Button>
          </>
        ) : (
          <>
            {selected && (
              <Select
                label="Assessment history"
                value={selected.quarter}
                options={options}
                onChange={changeReview}
              />
            )}
            <div className="line end gp-actions">
              {history.length > 1 && (
                <Button
                  variant="quiet"
                  onClick={() => changePair(comparisonQuarters(history, selected.quarter))}
                >
                  <GitCompareArrows /> Compare quarters
                </Button>
              )}
              {selected && (
                <Button variant="quiet" onClick={() => edit({ review: selected, start: focus.pinned ?? 0 })}>
                  <Pencil /> Edit ratings
                </Button>
              )}
              {!!availablePeriods(history, today).length && (
                <Button variant={selected ? 'quiet' : 'primary'} onClick={() => edit({ start: 0 })}>
                  <Plus /> New assessment
                </Button>
              )}
            </div>
          </>
        )}
      </div>
      {!example && !comparing && (
        <AssessmentRequests
          key={person.id}
          {...props}
          pending={pending}
          update={update}
          select={changeReview}
          rate={(requested) =>
            edit({ requested, start: 0, review: history.find((r) => r.quarter === requested) })
          }
        />
      )}
      {review ? (
        <>
          <SkillRatings
            person={person.title}
            review={review}
            earlier={comparing ? earlier : undefined}
            perspective={perspective}
            focus={focus}
          />
          <SkillEvidence
            items={items}
            open={open}
            review={review}
            earlier={comparing ? earlier : undefined}
            focus={focus}
            onEdit={(start) => edit({ review, start })}
          />
          {history.length === 1 && <small>Save a second quarter to compare ratings over time.</small>}
        </>
      ) : (
        <div className="skill-empty">
          <RadarChart
            axes={skills.map((s) => s.axis)}
            label={'Skills for ' + person.title + ' · No ratings yet'}
            max={5}
            series={[]}
          />
          <div>
            <strong>No ratings yet</strong>
            <p>
              Start an assessment to compare self and manager ratings across {skills.length} competencies.
            </p>
          </div>
        </div>
      )}
      {editor && (
        <AssessmentDialog
          pending={pending}
          {...props}
          {...editor}
          select={changeReview}
          close={() => edit(undefined)}
        />
      )}
    </Panel>
  )
}
