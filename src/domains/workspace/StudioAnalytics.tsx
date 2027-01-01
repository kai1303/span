import { useState } from 'react'
import { Button, Field, Input, Modal, Panel, Select } from '../../design-system'
import { agentIds, agentNames, type AgentId } from './agents'
import { performanceSummary, type Prices } from './studioFeatures'
import type { TestRun } from './studioRequests'

const dollars = (value: number) => '$' + value.toFixed(6)
export function StudioAnalytics({
  history,
  agent,
  prices,
  change,
  close,
}: {
  history: TestRun[]
  agent: AgentId
  prices: Prices
  change: (prices: Prices) => void
  close: () => void
}) {
  const [provider, select] = useState(agent)
  const [rates, set] = useState(prices)
  const [input, enter] = useState(String(prices[agent]?.input ?? ''))
  const [output, write] = useState(String(prices[agent]?.output ?? ''))
  const valid = [input, output].every((v) => v.trim() && Number(v) >= 0 && Number(v) <= 1000000)
  const preview = { ...rates }
  if (valid) preview[provider] = { input: Number(input), output: Number(output) }
  else delete preview[provider]
  const summary = performanceSummary(history, preview)
  const invalid = !valid && !!(input || output)
  return (
    <Modal
      title="Run analytics"
      size="project"
      onClose={close}
      footer={
        <>
          <Button variant="quiet" onClick={close}>
            Back
          </Button>
          <Button
            variant="primary"
            disabled={invalid}
            onClick={() => {
              change(preview)
              close()
            }}
          >
            Apply rates to draft
          </Button>
        </>
      }
    >
      <div className="pub-body studio-analytics">
        <div className="studio-grid">
          <Panel className="pub-preview">
            <small>Completed</small>
            <strong>
              {summary.completed} of {history.length}
            </strong>
          </Panel>
          <Panel className="pub-preview">
            <small>Median duration</small>
            <strong>{summary.median === undefined ? '—' : Math.round(summary.median) + ' ms'}</strong>
          </Panel>
          <Panel className="pub-preview">
            <small>Estimated cost · {summary.priced} priced runs</small>
            <strong>{summary.priced ? dollars(summary.cost) : 'No rates'}</strong>
          </Panel>
        </div>
        <small>
          Last 10 runs. Estimates use one token per four saved characters and your current USD rates. Provider
          overhead, tools and truncated text are excluded. Billing totals are unavailable.
        </small>
        <div className="line studio-tools">
          <Select
            label="Pricing provider"
            value={provider}
            options={agentIds.map((value) => ({ value, label: agentNames[value] }))}
            onChange={(id) => {
              set(preview)
              select(id)
              enter(String(preview[id]?.input ?? ''))
              write(String(preview[id]?.output ?? ''))
            }}
            disabled={invalid}
          />
          <Field className="auto-field">
            Input USD per million tokens
            <Input
              type="number"
              min={0}
              step="any"
              value={input}
              placeholder="Unset"
              onChange={(e) => enter(e.target.value)}
            />
          </Field>
          <Field className="auto-field">
            Output USD per million tokens
            <Input
              type="number"
              min={0}
              step="any"
              value={output}
              placeholder="Unset"
              onChange={(e) => write(e.target.value)}
            />
          </Field>
          <Button
            variant="quiet"
            onClick={() => {
              enter('')
              write('')
            }}
          >
            Clear rates
          </Button>
        </div>
        <small role="status">
          {invalid
            ? 'Enter both rates between 0 and 1,000,000 or clear both.'
            : 'Save the profile to keep these rates.'}
        </small>
        {summary.rows.map(({ run, input, output, cost }) => (
          <Panel key={run.number} className="pub-preview">
            <div className="line pub-target">
              <strong>
                Run {run.number} · {agentNames[run.request.agent]} · {run.status}
              </strong>
              <span>
                {run.elapsed === undefined ? 'Duration unavailable' : run.elapsed + ' ms'} ·{' '}
                {cost === undefined ? 'No rate' : dollars(cost)}
              </span>
            </div>
            <small>
              {run.at && new Date(run.at).toLocaleString() + ' · '}~{input} input tokens · ~{output} output
              tokens{run.delegate && ' · Delegated to ' + run.delegate}
            </small>
          </Panel>
        ))}
      </div>
    </Modal>
  )
}
