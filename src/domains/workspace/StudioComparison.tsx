import { useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { Button, Modal, Notice, Panel, Pill, Select, Switcher } from '../../design-system'
import { AgentMarkdown } from '../../design-system/replies/AgentMarkdown'
import { CopyButton } from '../../design-system/replies/CodeBlock'
import { agentNames } from './agents'
import { requestText, runChanges, type TestRun } from './studioRequests'

export function StudioComparison({ history, close }: { history: TestRun[]; close: () => void }) {
  const [view, select] = useState<'Responses' | 'Requests'>('Responses')
  const [[first, second], choose] = useState(() => {
    const completed = history.filter((run) => run.status === 'Completed')
    const recent = completed.length >= 2 ? completed : history
    return [recent[1], recent[0]]
  })
  const changes = runChanges(first, second)
  return (
    <Modal title="Compare runs" size="project" onClose={close}>
      <div className="pub-body studio-comparison">
        <div className="line pub-target">
          <Switcher
            label="Compare"
            options={['Responses', 'Requests'] as const}
            value={view}
            onChange={select}
            panelId="studio-comparison"
          />
          <Button variant="quiet" onClick={() => choose([second, first])}>
            <ArrowLeftRight /> Swap runs
          </Button>
        </div>
        <div className="line studio-tools" role="status" aria-label="Run differences">
          <small>{changes.length ? 'Changed' : 'No differences in these saved runs'}</small>
          {changes.map((label) => (
            <Pill key={label}>{label}</Pill>
          ))}
        </div>
        {view === 'Responses' && first.input.trim() === second.input.trim() && (
          <Panel className="pub-preview">
            <small>Shared input</small>
            <div className="pub-description">{first.input.trim()}</div>
          </Panel>
        )}
        <div className="studio-workspace" id="studio-comparison" role="tabpanel" aria-label={view}>
          {[first, second].map((run, index) => (
            <Panel key={index} className="pub-body studio-column">
              <div className="line pub-target">
                <Select
                  label={index === 0 ? 'First run' : 'Second run'}
                  value={String(run.number)}
                  options={history
                    .filter((candidate) => candidate !== (index === 0 ? second : first))
                    .map(({ number, request, status }) => ({
                      value: String(number),
                      label: `Run ${number} · ${agentNames[request.agent]} · ${status}`,
                    }))}
                  onChange={(id) => {
                    const next = history.find((candidate) => String(candidate.number) === id)
                    if (next) choose(index === 0 ? [next, second] : [first, next])
                  }}
                />
                {view === 'Responses' && run.output && (
                  <CopyButton key={run.number} label={`Copy run ${run.number} Markdown`} text={run.output} />
                )}
              </div>
              {view === 'Requests' ? (
                <div key={run.number} className="studio-result">
                  {requestText(run.request)}
                </div>
              ) : (
                <>
                  {run.error && <Notice>{run.error}</Notice>}
                  {run.output ? (
                    <div key={run.number} className="studio-result">
                      <AgentMarkdown text={run.output} />
                    </div>
                  ) : (
                    <small>No response recorded.</small>
                  )}
                </>
              )}
            </Panel>
          ))}
        </div>
      </div>
    </Modal>
  )
}
