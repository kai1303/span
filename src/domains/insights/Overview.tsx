import { GitHubSummary } from '../workspace/GitHubResults'
import { useFlow } from './useFlow'
import { FlowPanel } from './FlowPanel'
import { AlignmentPanel } from './AlignmentPanel'
import { PredictabilityPanel } from './PredictabilityPanel'
import { QualityPanel } from './QualityPanel'
import { BenchmarkPanel } from './BenchmarkPanel'
import { ClassifyTasks, type ClassificationActions } from './ClassifyTasks'
import { NextMoves } from './NextMoves'
import { InvestmentPanel } from './InvestmentPanel'
import { useMemo, useState } from 'react'
import { Button, Select } from '../../design-system'
import { Period } from './Period'
import { WorkFlowChart } from './WorkFlowChart'
import { overviewData } from './overviewData'
import { Scorecard } from './Scorecard'
import { DeliveryPanels } from './DeliveryPanels'
import { InsightDetails } from './InsightDetails'
import type { InsightProps } from './Summary'
import './overview.css'

export function Overview(props: InsightProps & ClassificationActions & { personal?: boolean }) {
  const [project, setProject] = useState('')
  const [review, showReview] = useState(false)
  const [owner, setOwner] = useState('')
  const { items, from, to, days, today, custom } = props
  const data = useMemo(
    () => overviewData(items, { from, to, days, custom }, today, project, owner),
    [items, from, to, days, custom, today, project, owner],
  )
  const key = JSON.stringify([from, to, project, owner])
  const classify = () => showReview(true)
  const flow = useFlow(props, project, owner)
  return (
    <>
      <Period {...props}>
        <div className="line io-filters">
          <Select
            label="Project"
            value={project}
            options={[
              { value: '', label: 'All projects' },
              ...data.allProjects.map((r) => ({ value: r.id, label: r.title })),
            ]}
            onChange={setProject}
            className="cr-filter"
          />
          <Select
            label="Owner"
            value={owner}
            options={[
              { value: '', label: 'All owners' },
              ...data.owners.map((r) => ({ value: r.id, label: r.title })),
              { value: 'unassigned', label: 'Unassigned' },
            ]}
            onChange={setOwner}
            className="cr-filter"
          />
          {(project || owner) && (
            <Button
              variant="quiet"
              onClick={() => {
                setProject('')
                setOwner('')
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </Period>
      {!props.personal && <Scorecard key={'stats' + key} view={props} data={data} />}
      <NextMoves
        key={'moves' + key}
        view={props}
        moves={[...data.moves, ...flow.moves]}
        onClassify={data.allocation.candidates.length ? classify : undefined}
      />
      <PredictabilityPanel key={'deadlines' + key} view={props} data={data} />
      <FlowPanel key={'flow-intelligence' + key} view={props} source={flow} ask={props.classify} />
      <InvestmentPanel key={'investment' + key} view={props} data={data} onClassify={classify} />
      <AlignmentPanel key={'alignment' + key} view={props} data={data} />
      {review && (
        <ClassifyTasks
          key={key}
          candidates={data.allocation.candidates}
          classify={props.classify}
          save={props.save}
          close={() => showReview(false)}
        />
      )}
      <QualityPanel key={'quality' + key} view={props} data={data} source={flow} />
      <BenchmarkPanel key={'benchmarks' + key} view={props} data={data} timings={flow.result} />
      {!props.personal && (
        <>
          <DeliveryPanels key={'charts' + key} view={props} data={data} />
          <WorkFlowChart key={'flow' + key} {...props} scope={data.scope} />
          <InsightDetails key={'details' + key} view={props} data={data} />
        </>
      )}
      <GitHubSummary destination="insights" {...flow.feed} />
    </>
  )
}
