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

export function Overview(props: InsightProps) {
  const [project, setProject] = useState('')
  const [owner, setOwner] = useState('')
  const { items, from, to, days, today, custom } = props
  const data = useMemo(
    () => overviewData(items, { from, to, days, custom }, today, project, owner),
    [items, from, to, days, custom, today, project, owner],
  )
  const key = JSON.stringify([from, to, project, owner])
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
      <Scorecard key={'stats' + key} view={props} data={data} />
      <DeliveryPanels key={'charts' + key} view={props} data={data} />
      <WorkFlowChart key={'flow' + key} {...props} scope={data.scope} />
      <InsightDetails key={'details' + key} view={props} data={data} />
    </>
  )
}
