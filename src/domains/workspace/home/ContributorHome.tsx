import { useEngineering } from '../developmentSource'
import { ResumeWork } from './ResumeWork'
import { WorkQueues } from './WorkQueues'
import { HomeMoves } from '../../insights/NextMoves'
import { useState, type ReactNode } from 'react'
import { NotebookPen, Plug } from 'lucide-react'
import { LoadingIndicator, Anchor, Button, toast } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import { contributorWork, standupDraft } from '../contributor'
import { example } from '../repository'
import { Attention } from './Attention'
import type { BriefingModel } from './useBriefing'
import { DailyBriefing } from './DailyBriefing'
import { ContributorPanels } from './ContributorPanels'
import { LatestBlogs } from './LatestBlogs'
import './home.css'
import './attention.css'
import '../contributor.css'

export function ContributorHome({
  planner,
  loadDelivery,
  now,
  ...props
}: SummaryProps & {
  planner: ReactNode
  loadDelivery: () => Promise<void>
  now: Date
  briefing: BriefingModel
  askGraph?: (prompt: string) => void
}) {
  const [loading, setLoading] = useState(false)
  const engineering = useEngineering()
  const work = contributorWork(props.items, props.today)
  return (
    <div className="em-home">
      <div className="line contributor-actions">
        <h2>My day</h2>
        <div className="line">
          {example && !props.items.some((r) => r.id === 'ic-query-latency') && (
            <Button
              variant="quiet"
              disabled={loading}
              aria-busy={loading}
              aria-label={loading ? 'Loading delivery example' : undefined}
              onClick={async () => {
                setLoading(true)
                try {
                  await loadDelivery()
                  toast.success('Delivery example loaded')
                } catch {
                  toast.error('Could not load example')
                } finally {
                  setLoading(false)
                }
              }}
            >
              {loading ? <LoadingIndicator /> : 'Load delivery example'}
            </Button>
          )}
          {!example && (
            <Anchor className="quiet" href="#/integrations">
              <Plug /> Connect apps
            </Anchor>
          )}
          <Button
            variant="pill"
            onClick={() =>
              props.create(
                'document',
                standupDraft(
                  work,
                  props.today,
                  engineering?.readClock() ?? now.getTime(),
                  engineering?.index,
                ),
              )
            }
          >
            <NotebookPen /> Draft standup
          </Button>
        </div>
      </div>
      <ResumeWork items={props.items} open={props.open} />
      <DailyBriefing {...props} />
      <div className="eh-today">
        <div className="eh-planner">{planner}</div>
        <Attention {...props} work={work} />
      </div>
      <WorkQueues {...props} now={now.getTime()} />
      <HomeMoves {...props} />
      <ContributorPanels {...props} work={work} />
      {!example && <LatestBlogs today={props.today} />}
    </div>
  )
}
