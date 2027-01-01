import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { motion } from 'motion/react'
import { Button, Panel, ProgressBar, useControlMotion } from '../../../design-system'
import { amount, compact, type Section, type Totals } from './portfolio'

type Props = { data: Totals; unit: string; show: (s: Section) => void; addSeats: () => void }
export function Indicators({ data, unit, show, addSeats }: Props) {
  const { progress, goals, roi, benefit, cost, capacity, plans } = data
  const { update } = useControlMotion()
  const net = benefit - cost
  return (
    <Panel aria-label="Strategy metrics" className="pane st-indicators">
      <Button onClick={() => show('objective')}>
        <span className="line">
          <TwoToneIcon {...workspaceGlyphs.objectives} size="auto" />
          Objective progress
        </span>
        <motion.strong {...update} key={progress}>
          {progress == null ? '—' : progress + '%'}
        </motion.strong>
        <small>
          {goals.length} objective{goals.length === 1 ? '' : 's'}
        </small>
        {progress != null && <ProgressBar value={progress} label="Average objective progress" />}
      </Button>
      <Button onClick={() => show('strategy')}>
        <span className="line">
          <TwoToneIcon {...workspaceGlyphs.initiatives} size="auto" />
          Expected ROI
        </span>
        <motion.strong {...update} key={roi} data-loss={roi != null && roi < 0}>
          {roi == null ? '—' : amount(roi) + '%'}
        </motion.strong>
        <small>
          {roi == null ? 'No estimates' : (net > 0 ? '+' : '') + compact(net) + ' ' + unit + ' net benefit'}
        </small>
      </Button>
      <Button onClick={() => show('strategy')}>
        <span className="line">
          <TwoToneIcon {...workspaceGlyphs.budget} size="auto" />
          Investment
        </span>
        <motion.strong {...update} key={unit + cost}>
          {cost ? compact(cost) : '—'} <small>{unit}</small>
        </motion.strong>
        <small>
          {plans.length} estimated initiative{plans.length !== 1 ? 's' : ''}
        </small>
      </Button>
      <Button onClick={() => (capacity ? show('budget') : addSeats())}>
        <span className="line">
          <TwoToneIcon {...workspaceGlyphs.team} size="auto" />
          Headcount
        </span>
        <motion.strong {...update} key={capacity?.actual + '/' + capacity?.approved}>
          {capacity ? amount(capacity.actual) : '—'}{' '}
          {capacity && <small>/ {amount(capacity.approved)}</small>}
        </motion.strong>
        <small>
          {capacity
            ? Math.abs(capacity.remaining) + (capacity.remaining < 0 ? ' over plan' : ' open seats')
            : '+ Add headcount'}
        </small>
        {capacity && capacity.approved > 0 && (
          <ProgressBar value={(100 * capacity.actual) / capacity.approved} label="Filled seats" />
        )}
      </Button>
    </Panel>
  )
}
