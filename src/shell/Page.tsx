import { DelegationPage } from '../domains/people/delegation/DelegationPage'
import { CapacityPage } from '../domains/delivery/capacity/CapacityPage'
import { sampleCapacity, sampleHistory } from '../domains/workspace/sampleCapacity'
import { example, endpoint } from '../domains/workspace/repository'
import { taskClassifier } from './classifyTasks'
import { Operations } from '../domains/operations/Operations'
import { Dora } from '../domains/operations/DoraDashboard'
import { Panel } from '../design-system/primitives'
import { Collection } from '../collections/Collection'
import type { SummaryProps } from '../domains/contracts'
import { Summary as Delivery, RiskPage } from '../domains/delivery'
import { Team } from '../domains/people'
import { CommitmentPage, StakeholderPage, DecisionPage } from '../domains/stakeholders'
import { Dashboard as Strategy } from '../domains/strategy'
import { Summary as Insights } from '../domains/insights'
import { KnowledgePage } from '../domains/workspace/KnowledgePage'
import { Planner } from '../domains/workspace/Planner'
import { AppResults } from '../domains/workspace/AppResults'
import { GitHubResults } from '../domains/workspace/GitHubResults'
import { Integrations } from '../domains/workspace/Integrations'
import type { WorkspaceRole } from './entry'
import { contributorWork } from '../domains/workspace/contributor'
import { ContributorPanels } from '../domains/workspace/home/ContributorPanels'
import { ContributorHome } from '../domains/workspace/home/ContributorHome'
import { Home } from '../domains/workspace/home/Home'
import { RecordList } from '../collections/RecordList'
import type { RecordItem } from '../workspace'
import type { Page } from './navigation'

type Props = SummaryProps & {
  briefing: import('../domains/workspace/home/useBriefing').BriefingModel
  askGraph?: (prompt: string) => void
  role: WorkspaceRole
  route: Page
  loadSamples: () => Promise<void>
  now: Date
  save: (item: RecordItem) => Promise<void>
}
export function PageContent({ role, route, now, save, loadSamples, askGraph, briefing, ...props }: Props) {
  if (route.group === 'Operations')
    return (
      <Operations
        {...props}
        now={now.getTime()}
        deploymentQuery={route.deploymentQuery}
        loadSamples={loadSamples}
      />
    )
  if (route.key === 'metrics' && new URLSearchParams(route.insightQuery).get('view') === 'dora')
    return <Dora {...props} now={now.getTime()} query={route.insightQuery} />
  if (route.key === 'knowledge')
    return <KnowledgePage today={props.today} items={props.items} open={props.open} askGraph={askGraph} />
  if (route.key === 'integrations') return <Integrations items={props.items} save={save} />
  const results = <AppResults page={route.key} today={props.today} create={props.create} />
  if (role === 'ic' && route.key === 'insights')
    return (
      <div className="em-home">
        {results}
        <Insights
          classify={taskClassifier(endpoint)}
          {...props}
          personal
          now={now}
          query={route.insightQuery}
          save={save}
        />
        <ContributorPanels {...props} work={contributorWork(props.items, props.today)} />
      </div>
    )
  if (route.group === 'Insights')
    return (
      <>
        {route.key === 'insights' && results}
        <Insights
          classify={taskClassifier(endpoint)}
          {...props}
          now={now}
          query={route.insightQuery}
          save={save}
        />
      </>
    )
  if (route.key === 'strategy')
    return <Strategy {...props} section={route.path ? route.strategySection : undefined} save={save} />
  if (route.key === 'commitments') return <CommitmentPage {...props} save={save} />
  if (route.key === 'decisions') return <DecisionPage {...props} save={save} />
  if (route.key === 'stakeholders') return <StakeholderPage {...props} now={now} />
  if (role === 'em' && route.key === 'delegation')
    return (
      <DelegationPage
        {...props}
        save={save}
        loadSamples={example ? loadSamples : undefined}
        examplePlan={example ? sampleCapacity : undefined}
      />
    )
  if (role === 'em' && route.key === 'capacity')
    return (
      <CapacityPage
        {...props}
        save={save}
        examplePlan={example ? sampleCapacity : undefined}
        exampleHistory={example ? sampleHistory : undefined}
      />
    )
  if (route.key === 'risks') return <RiskPage {...props} save={save} />
  if (route.key === 'team')
    return (
      <>
        {results}
        <Team {...props} now={now} save={save} />
      </>
    )
  const planner = <Planner {...props} now={now} save={save} />
  if (route.key === 'calendar') return planner
  if (route.key === 'home') {
    const Dashboard = role === 'ic' ? ContributorHome : Home
    const pins = props.items.filter((i) => i.pinned)
    return (
      <>
        <Dashboard {...props} briefing={briefing} askGraph={askGraph} now={now} planner={planner} />
        {!!pins.length && (
          <Panel className="em-pins">
            <h2>Pinned</h2>
            <RecordList {...props} rows={pins} />
          </Panel>
        )}
      </>
    )
  }
  return (
    <div className="em-page">
      {route.group === 'Delivery' && (role === 'em' || route.key === 'roadmap') && <Delivery {...props} />}
      {route.key === 'projects' && <GitHubResults destination="delivery" />}
      {['tasks', 'projects', 'documents', 'roadmap'].includes(route.key) && results}
      {route.key !== 'roadmap' && <Collection {...props} kind={route.kind} save={save} />}
    </div>
  )
}
