import { useState } from 'react'
import { Play, Square } from 'lucide-react'
import { AgentTeam } from './design-system/AgentTeam'
import { Panel, Button, Tooltip } from './design-system'
import { RunTrace, type TraceVisit } from './design-system/RunTrace'
import { SourceDeck } from './design-system/SourceDeck'
import { AgentApproval } from './design-system/AgentApproval'

function TeamExample() {
  const [answer, respond] = useState('')
  const [stopped, stop] = useState<string[]>([])
  const jobs = [
    ['Coding', 'Retry interrupted uploads', 2],
    ['Intake', 'Add keyboard navigation', 1],
    ['Testing', 'Check empty project names', 3],
    ['Delivery', 'Restore sidebar position', 5],
  ] as const
  return (
    <div id="team-example">
      <div className="line lib-head">
        <h2>Agent team</h2>
        <small className="end">Simulation</small>
      </div>
      <AgentTeam
        title="Factory agents"
        context="4 on this project"
        agents={jobs.map(([name, task, step]) => {
          const off = stopped.includes(name)
          const done = step === 5
          const intake = name === 'Intake'
          const toggle = off ? 'Restart ' + name : 'Stop ' + name
          return {
            id: name,
            name,
            task,
            step,
            total: 5,
            state: done ? 'done' : off ? 'stopped' : intake && !answer ? 'waiting' : 'working',
            action: !done && (
              <Tooltip
                variant="quiet"
                aria-label={toggle}
                hint={toggle}
                onClick={() => stop(off ? stopped.filter((s) => s !== name) : [...stopped, name])}
              >
                {off ? <Play size={14} /> : <Square size={12} />}
              </Tooltip>
            ),
            detail:
              intake &&
              !off &&
              (answer ? (
                <>
                  <span role="status">You chose {answer}</span>
                  <Button variant="pill" onClick={() => respond('')}>
                    Change answer
                  </Button>
                </>
              ) : (
                <>
                  <span>Where should shortcuts work?</span>
                  <Button variant="primary" onClick={() => respond('Explorer')}>
                    Explorer
                  </Button>
                  <Button variant="pill" onClick={() => respond('All views')}>
                    All views
                  </Button>
                </>
              )),
          }
        })}
      />
    </div>
  )
}

function ApprovalExample() {
  const [state, decide] = useState<'wait' | 'open' | 'shut'>('wait')
  return (
    <div id="approval-example" style={{ maxWidth: 440 }}>
      <div className="line lib-head">
        <h2>Agent approval</h2>
        <small className="end">Simulation</small>
      </div>
      <div className="ds-run-trace">
        <div className="ds-trace-body">
          <div className="ds-trace-answer" role="status">
            <strong>
              {state === 'wait' ? 'Create a local branch?' : state === 'open' ? 'Allowed' : 'Denied'}
            </strong>
          </div>
          <AgentApproval
            state={state}
            facts={[
              ['Repository', 'search'],
              ['Branch', 'span/SF-586'],
              ['Checks', '12 passed'],
            ]}
          >
            {state === 'wait' ? (
              <>
                <Button variant="quiet" onClick={() => decide('shut')}>
                  Deny
                </Button>
                <Button variant="primary" onClick={() => decide('open')}>
                  Allow
                </Button>
              </>
            ) : (
              <Button variant="pill" onClick={() => decide('wait')}>
                Reset gate
              </Button>
            )}
          </AgentApproval>
        </div>
      </div>
    </div>
  )
}

export function RunExamples() {
  const [testing, run] = useState(false)
  const steps: TraceVisit[] = [
    {
      id: 'plan',
      name: 'Intake',
      station: 'plan',
      state: 'Complete',
      output: 'Planned resumable uploads',
      segments: [{ start: 0, ms: 1200 }],
    },
    {
      id: 'edit',
      name: 'Coding',
      station: 'write',
      state: 'Complete',
      output: 'Saved the last uploaded chunk',
      segments: [{ start: 1200, ms: 4100 }],
    },
    {
      id: 'tests',
      name: 'Testing',
      station: 'test',
      state: testing ? 'Working' : 'Failed',
      failed: !testing,
      running: testing,
      output: testing ? 'Checking interrupted transfers' : 'The upload timed out',
      segments: testing ? [] : [{ start: 5300, ms: 2400 }],
    },
  ]
  return (
    <Panel id="run-examples">
      <div className="line lib-head">
        <h2>Run history</h2>
        <Button className="end" variant="pill" onClick={() => run(!testing)}>
          {testing ? 'Stop preview' : 'Preview testing'}
        </Button>
      </div>
      <div style={{ maxWidth: 440, display: 'grid', gap: 12 }}>
        <RunTrace
          compact
          steps={[
            { name: 'Intake', station: 'plan', state: 'complete' },
            { name: 'Coding', station: 'write', state: 'complete' },
            { name: 'Testing', station: 'test', state: testing ? 'working' : 'blocked' },
            { name: 'Review', station: 'read', state: 'upcoming' },
            { name: 'Delivery', station: 'sum', state: 'upcoming' },
          ]}
        />
        <RunTrace
          steps={steps}
          title="Retry interrupted uploads"
          current="tests"
          summary={testing ? 'Running tests' : 'One step failed'}
          context="3 steps"
          tokens={testing ? null : 6840}
        />
      </div>
      <ApprovalExample />
      <TeamExample />
      <div className="line lib-head" id="source-example">
        <h2>Source details</h2>
      </div>
      <SourceDeck
        sources={[
          {
            title: 'Retry policy',
            kind: 'Decision',
            note: '1 action',
            detail: <p>Retries stop after the third attempt.</p>,
          },
          {
            title: 'Delivery notes',
            kind: 'Document',
            note: 'No use reported',
            detail: <p>Deployments require a passing build.</p>,
          },
        ]}
      />
    </Panel>
  )
}
