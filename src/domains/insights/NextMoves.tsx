import { JourneyList } from './JourneyList'
import { useContext, useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, Sparkles } from 'lucide-react'
import { Button, Panel } from '../../design-system/primitives'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import type { SummaryProps } from '../contracts'
import { Drilldown, useDrilldown } from './Drilldown'
import { MoveSession, moveKey } from './moveSession'
import type { Move } from './moveRules'
import { MoveActions } from './MoveActions'
import { deadlineEvidence } from './predictability'
import { homeMoves } from './overviewData'
import { insightView } from './view'
import './moves.css'

const icons = {
  blocked: workspaceGlyphs.risks,
  pickup: workspaceGlyphs.time,
  aging: workspaceGlyphs.calendar,
  slowReview: workspaceGlyphs.time,
  rework: workspaceGlyphs.bug,
  release: workspaceGlyphs.calendar,
  alignment: workspaceGlyphs.roadmap,
  risks: workspaceGlyphs.risks,
  overdue: workspaceGlyphs.calendar,
  deadlines: workspaceGlyphs.calendar,
  timing: workspaceGlyphs.time,
  fixes: workspaceGlyphs.bug,
  labels: workspaceGlyphs.tag,
}

export function HomeMoves(view: SummaryProps) {
  const { items, today } = view
  const moves = useMemo(() => homeMoves(items, insightView('insights', '', today), today), [items, today])
  return <NextMoves view={view} moves={moves} compact />
}

export function NextMoves({
  view,
  moves,
  compact,
  onClassify,
}: {
  view: SummaryProps
  moves: Move[]
  compact?: boolean
  onClassify?: () => void
}) {
  const session = useContext(MoveSession)!
  const { selection, select, close } = useDrilldown()
  const visible = moves.filter((m) => !session.dismissed.includes(moveKey(m)))
  const hidden = moves.length - visible.length
  const [all, setAll] = useState(false)
  const shown = compact
    ? visible.filter((m, i) => i === 0 || m.id === 'deadlines')
    : all
      ? visible
      : visible.slice(0, 3)
  if (compact && !moves.length) return null
  return (
    <Panel className="pane ins-panel im-moves" aria-label="Next Moves" data-compact={compact}>
      <div className="line ins-head">
        {compact && <TwoToneIcon {...workspaceGlyphs.insights} />}
        <h2>Next Moves</h2>
        {hidden > 0 && (
          <Button variant="quiet" onClick={() => session.restore(moves.map(moveKey))}>
            Restore {hidden}
          </Button>
        )}
        {!compact && visible.length > 3 && (
          <Button
            variant="quiet"
            className="end"
            aria-expanded={all}
            onClick={() => {
              if (all && visible.slice(3).some((m) => m.id === selection)) select('')
              setAll(!all)
            }}
          >
            {all ? 'Show less' : 'Show all ' + visible.length}
            {all ? <ChevronDown /> : <ChevronRight />}
          </Button>
        )}
        {compact && (
          <Button variant="quiet" className="end" onClick={() => view.go('insights')}>
            Insights <ArrowUpRight />
          </Button>
        )}
      </div>
      {!visible.length && (
        <small>{hidden ? 'Dismissed for this session.' : 'No actions suggested for this selection.'}</small>
      )}
      {shown.map((m) => {
        const expanded = selection === m.id
        return (
          <div className="im-move" key={m.id}>
            <Button
              className="im-signal"
              aria-expanded={expanded}
              onClick={() => (expanded ? close() : select(m.id))}
            >
              <TwoToneIcon {...icons[m.id]} size="auto" data-kind={m.id} />
              <strong>{m.title}</strong>
              <small>
                {m.summary ??
                  (m.journeys
                    ? m.journeys.length + (m.journeys.length === 1 ? ' PR' : ' PRs')
                    : m.rows.length)}
              </small>
              {expanded ? <ChevronDown /> : <ChevronRight />}
            </Button>
            {expanded && (
              <div className="im-action">
                <p>{m.reason}</p>
                <p>{m.action}</p>
                <div className="line">
                  {m.id === 'labels' && onClassify && (
                    <Button variant="pill" onClick={onClassify}>
                      <Sparkles />
                      Classify with AI
                    </Button>
                  )}
                  <MoveActions move={m} create={view.create} onDismiss={close} />
                </div>
              </div>
            )}
            {expanded && m.journeys && <JourneyList view={view} rows={m.journeys} />}
            <Drilldown
              inline
              view={view}
              describe={m.id === 'deadlines' ? (r) => deadlineEvidence(r, view.today) : undefined}
              completionDetails
              title={expanded && !m.journeys ? 'Evidence' : undefined}
              rows={m.rows}
              close={close}
            />
          </div>
        )
      })}
    </Panel>
  )
}
