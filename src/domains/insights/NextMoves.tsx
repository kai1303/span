import { JourneyList } from './JourneyList'
import { useContext, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  MapPinned,
  ListPlus,
  MessageCircle,
  Tag,
  Timer,
  Bug,
  Sparkles,
} from 'lucide-react'
import { Button, Panel, toast } from '../../design-system/primitives'
import type { SummaryProps } from '../contracts'
import { Drilldown, useDrilldown } from './Drilldown'
import { MoveSession, moveKey } from './moveSession'
import { followUp, type Move } from './moveRules'
import { deadlineEvidence } from './predictability'
import { homeMoves } from './overviewData'
import { insightView } from './view'
import './moves.css'

const icons = {
  blocked: CircleAlert,
  pickup: Timer,
  aging: CalendarClock,
  slowReview: Timer,
  rework: Bug,
  release: CalendarClock,
  alignment: MapPinned,
  risks: CircleAlert,
  overdue: CalendarClock,
  deadlines: CalendarClock,
  timing: Timer,
  fixes: Bug,
  labels: Tag,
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
        const Icon = icons[m.id]
        const expanded = selection === m.id
        const draft = expanded ? followUp(m) : undefined
        return (
          <div className="im-move" key={m.id}>
            <Button
              className="im-signal"
              aria-expanded={expanded}
              onClick={() => (expanded ? close() : select(m.id))}
            >
              <Icon aria-hidden data-kind={m.id} />
              <strong>{m.title}</strong>
              <small>
                {m.summary ??
                  (m.journeys
                    ? m.journeys.length + (m.journeys.length === 1 ? ' PR' : ' PRs')
                    : m.rows.length)}
              </small>
              {expanded ? <ChevronDown /> : <ChevronRight />}
            </Button>
            {draft && (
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
                  <Button variant="pill" onClick={() => view.create('issue', draft)}>
                    <ListPlus /> Create task
                  </Button>
                  <Button
                    variant="pill"
                    onClick={() => {
                      if (
                        !session.agentDraft.current?.(
                          'Suggest a concrete next step and how to verify it. Use only this evidence.\n\n' +
                            draft.body,
                        )
                      )
                        toast.info(
                          'Finish the current chat or clear its draft before asking about this move.',
                        )
                    }}
                  >
                    <MessageCircle /> Ask agent
                  </Button>
                  <Button
                    variant="quiet"
                    onClick={() => {
                      close()
                      session.dismiss(m)
                    }}
                  >
                    Dismiss
                  </Button>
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
