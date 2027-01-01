import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button, Disclosure, Field, Input, Notice, Panel, Pill, TextArea } from '../../design-system'
import { AgentMarkdown } from '../../design-system/replies/AgentMarkdown'
import { agentNames, type AgentId } from './agents'
import { example } from './repository'
import { scenarioResult, suiteProblem, type Scenario } from './studioRequests'
import type { useStudioTests } from './useStudioTests'

type Props = {
  scenarios: Scenario[]
  change: (scenarios: Scenario[]) => void
  input: string
  provider: AgentId
  ready: boolean
  disabled: boolean
  tests: ReturnType<typeof useStudioTests>
  start: () => void
}

export function StudioSuite({ scenarios, change, input, provider, ready, disabled, tests, start }: Props) {
  const count = scenarios.length
  const [editing, editCase] = useState<number>()
  function add(sample = '') {
    editCase(count)
    change([...scenarios, { name: '', input: sample, expected: '' }])
  }
  function edit(index: number, patch: Partial<Scenario>) {
    change(scenarios.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  }
  return (
    <>
      <div className="line studio-tools">
        <Button variant="action" disabled={disabled || count >= 10} onClick={() => add()}>
          <Plus /> Add scenario
        </Button>
        {input.trim() && (
          <Button variant="quiet" disabled={disabled || count >= 10} onClick={() => add(input)}>
            Add current input
          </Button>
        )}
        <small>{count} / 10</small>
      </div>
      <small>
        Save the profile to keep these scenarios. Expected text is optional and matches any part of the saved
        reply, ignoring case.
      </small>
      {example ? (
        <Notice>Preview only. Examples never call a provider.</Notice>
      ) : tests.testing ? (
        <div className="line studio-tools">
          <Button variant="action" onClick={tests.stop}>
            {tests.progress ? 'Stop suite' : 'Stop test'}
          </Button>
          <small role="status">{tests.progress || 'Playground test in progress'}</small>
        </div>
      ) : (
        count > 0 && (
          <>
            <small>
              {count} {count === 1 ? 'request' : 'requests'} to {agentNames[provider]} with current
              instructions, knowledge and memory. Tools stay off. Provider charges may apply.
            </small>
            <Button
              variant="action"
              disabled={disabled || !ready || !!suiteProblem(scenarios)}
              onClick={() => {
                editCase(undefined)
                start()
              }}
            >
              Run suite
            </Button>
          </>
        )
      )}
      {scenarios.map(({ name, input, expected }, index) => {
        const last = tests.history.find(
          (run) =>
            run.scenario?.name === name.trim() &&
            run.scenario.expected === expected.trim() &&
            run.input === input,
        )
        return (
          <Panel
            key={index}
            className="pub-body pub-preview studio-case"
            aria-label={`Scenario ${index + 1}`}
          >
            <div className="line studio-tools">
              <strong>{name.trim() || `Scenario ${index + 1}`}</strong>
              {last && <Pill>{scenarioResult(last)}</Pill>}
              <Button
                variant="quiet"
                className="end"
                disabled={disabled}
                onClick={() => editCase(editing === index ? undefined : index)}
              >
                {editing === index ? 'Done' : 'Edit'}
              </Button>
              <Button
                variant="quiet"
                aria-label={`Remove scenario ${index + 1}`}
                disabled={disabled}
                onClick={() => {
                  editCase(undefined)
                  change(scenarios.filter((_, i) => i !== index))
                }}
              >
                <Trash2 />
              </Button>
            </div>
            {editing !== index && expected.trim() && <small>Expected text · {expected.trim()}</small>}
            {editing !== index && last && (
              <Disclosure label={`Last result · Run ${last.number}`}>
                {last.error && <Notice>{last.error}</Notice>}
                {last.output && (
                  <div className="studio-result">
                    <AgentMarkdown text={last.output} />
                  </div>
                )}
              </Disclosure>
            )}
            {editing === index && (
              <>
                <Field className="auto-field">
                  Scenario name
                  <Input
                    value={name}
                    maxLength={70}
                    autoFocus
                    disabled={disabled}
                    onChange={(event) => edit(index, { name: event.target.value })}
                  />
                </Field>
                <Field className="auto-field">
                  Scenario input
                  <TextArea
                    rows={3}
                    maxLength={4000}
                    value={input}
                    disabled={disabled}
                    onChange={(event) => edit(index, { input: event.target.value })}
                  />
                </Field>
                <Field className="auto-field">
                  Expected text
                  <Input
                    value={expected}
                    maxLength={200}
                    placeholder="Optional"
                    disabled={disabled}
                    onChange={(event) => edit(index, { expected: event.target.value })}
                  />
                </Field>
              </>
            )}
          </Panel>
        )
      })}
    </>
  )
}
