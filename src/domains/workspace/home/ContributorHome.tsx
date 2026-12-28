import { HomeMoves } from '../../insights/NextMoves'
import type { ReactNode } from 'react'
import { NotebookPen, Plug } from 'lucide-react'
import { Anchor, Button } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import { contributorWork, standupDraft } from '../contributor'
import { example } from '../repository'
import { Attention } from './Attention'
import type { BriefingModel } from './useBriefing'
import { DailyBriefing } from './DailyBriefing'
import { ContributorPanels } from './ContributorPanels'
import './home.css'
import './attention.css'
import '../contributor.css'

export function ContributorHome({
  planner,
  ...props
}: SummaryProps & { planner: ReactNode; briefing: BriefingModel; askGraph?: (prompt: string) => void }) {
  const work = contributorWork(props.items, props.today)
  return (
    <div className="em-home">
      <div className="line contributor-actions">
        <h2>My day</h2>
        <div className="line">
          {!example && (
            <Anchor className="quiet" href="#/integrations">
              <Plug /> Connect apps
            </Anchor>
          )}
          <Button variant="pill" onClick={() => props.create('document', standupDraft(work, props.today))}>
            <NotebookPen /> Draft standup
          </Button>
        </div>
      </div>
      <DailyBriefing {...props} />
      <div className="eh-today">
        <div className="eh-planner">{planner}</div>
        <Attention {...props} work={work} />
      </div>
      <HomeMoves {...props} />
      <ContributorPanels {...props} work={work} />
    </div>
  )
}
