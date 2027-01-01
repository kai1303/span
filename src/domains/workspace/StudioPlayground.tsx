import { useRef, useState, type ReactNode } from 'react'
import { Button, Disclosure, Field, Notice, Panel, Pill, Switcher, TextArea } from '../../design-system'
import { AgentMarkdown } from '../../design-system/replies/AgentMarkdown'
import { CopyButton } from '../../design-system/replies/CodeBlock'
import { agentNames } from './agents'
import { example } from './repository'
import { requestText, scenarioResult, type TestRun } from './studioRequests'
import { StudioComparison } from './StudioComparison'
import type { useStudioTests } from './useStudioTests'

type Props = {
  turns: TestRun[]
  follow: (run?: TestRun) => void
  delegate?: (run: TestRun) => void
  suite: ReactNode
  tests: ReturnType<typeof useStudioTests>
  request: TestRun['request']
  input: string
  enter: (input: string) => void
  saved: boolean
  memory: boolean
  ready: boolean
  disabled: boolean
  start: (savedInput?: string) => void
}

function Preview({ request }: { request: TestRun['request'] }) {
  return <div className="studio-result">{requestText(request)}</div>
}

export function StudioPlayground({
  turns,
  follow,
  delegate,
  suite,
  tests,
  request,
  input,
  enter,
  saved,
  memory,
  ready,
  disabled,
  start,
}: Props) {
  const [view, select] = useState<'Playground' | 'Test suite' | 'Run history'>('Playground')
  const [comparing, compare] = useState(false)
  const { history, current, stream, testing } = tests
  const response = stream || current?.output
  const field = useRef<HTMLTextAreaElement>(null)
  function resume(run?: TestRun) {
    follow(run)
    select('Playground')
    requestAnimationFrame(() => field.current?.focus())
  }
  function actions(run: TestRun) {
    if (example || run.status !== 'Completed' || !run.output) return null
    return (
      <div className="line studio-tools">
        {!run.delegate && run.request.agent === request.agent && (
          <Button variant="action" disabled={disabled} onClick={() => resume(run)}>
            Follow up
          </Button>
        )}
        {delegate && !run.delegate && (
          <Button
            variant="action"
            disabled={disabled}
            onClick={() => {
              select('Playground')
              delegate(run)
            }}
          >
            Delegate
          </Button>
        )}
      </div>
    )
  }
  const context = [
    request.skill?.name,
    request.quote && 'Knowledge',
    memory && 'Memory',
    request.spanMcp && 'Span MCP',
  ].filter(Boolean)
  return (
    <Panel className="pub-body studio-column">
      <Switcher
        label="Tests"
        fit
        options={['Playground', 'Test suite', 'Run history'] as const}
        value={view}
        onChange={select}
        panelId="studio-tests"
        count={(tab) => (tab === 'Run history' ? history.length : undefined)}
      />
      <div id="studio-tests" className="pub-body" role="tabpanel" aria-label={view}>
        {view === 'Test suite' ? (
          suite
        ) : view === 'Playground' ? (
          <>
            {turns.length > 0 && (
              <>
                <div className="line pub-target">
                  <strong>Following up on run {turns.at(-1)?.number}</strong>
                  <Button variant="quiet" disabled={disabled} onClick={() => resume()}>
                    New conversation
                  </Button>
                </div>
                <small>
                  Includes up to three earlier turns, with 500 characters of each input and 1,000 of each
                  reply. Review the excerpts before sending.
                </small>
                <Disclosure label="Conversation">
                  {turns.map((turn) => (
                    <div className="pub-preview" key={turn.number}>
                      <strong>{turn.input}</strong>
                      <div className="studio-result">
                        <AgentMarkdown text={turn.output} />
                      </div>
                    </div>
                  ))}
                </Disclosure>
              </>
            )}
            <Field className="auto-field">
              {turns.length ? 'Follow-up question' : 'Sample input'}
              <TextArea
                ref={field}
                placeholder="Enter sample input"
                value={input}
                maxLength={4000}
                rows={5}
                disabled={disabled}
                onChange={(e) => enter(e.target.value)}
              />
            </Field>
            {context.length > 0 && (
              <div className="line studio-tools">
                {context.map((label) => (
                  <Pill key={String(label)}>{label}</Pill>
                ))}
              </div>
            )}
            <Disclosure label="Preview request">
              <Preview request={request} />
            </Disclosure>
            {example ? (
              <Notice>Preview only. Examples never call a provider.</Notice>
            ) : (
              <>
                <small>
                  {request.spanMcp
                    ? 'Codex can look up live public workspace records for this test.'
                    : 'The next test sends the preview text to ' +
                      agentNames[request.agent] +
                      ' with workspace tools off.'}{' '}
                  Provider charges may apply.{' '}
                  {saved
                    ? 'Run history saves requests and responses automatically.'
                    : 'Run history is kept when you save this profile.'}
                </small>
                {testing ? (
                  <Button variant="action" onClick={tests.stop}>
                    {tests.progress ? 'Stop suite' : 'Stop test'}
                  </Button>
                ) : (
                  <Button
                    variant="action"
                    disabled={disabled || !ready || !input.trim()}
                    onClick={() => start()}
                  >
                    {request.spanMcp ? 'Test with Span MCP' : turns.length ? 'Send follow-up' : 'Test agent'}
                  </Button>
                )}
                <div role="status" className="pub-body">
                  {testing && <small>{tests.progress || `Testing with ${agentNames[request.agent]}…`}</small>}
                  {current && (
                    <div className="line studio-tools">
                      <small>
                        {current.status} · Run {current.number}
                        {current.delegate && ' · ' + current.delegate}
                        {current.parent && ' · From run ' + current.parent}
                        {current.request.spanMcp && ' · Span MCP'}
                      </small>
                      {current.output && <CopyButton label="Copy Markdown" text={current.output} />}
                    </div>
                  )}
                  {response && (
                    <div className="studio-result" aria-label="Test response">
                      <AgentMarkdown text={response} streaming={testing} />
                    </div>
                  )}
                  {current?.error && <Notice role="alert">{current.error}</Notice>}
                </div>
                {current && actions(current)}
              </>
            )}
          </>
        ) : (
          <>
            <small>
              {saved
                ? 'This agent keeps its last 10 tests. Clearing history removes them immediately.'
                : 'Save the profile to keep the last 10 tests with this agent.'}
            </small>
            {testing && <small role="status">Test in progress. Return to Playground to stop it.</small>}
            {history.length >= 2 && (
              <Button variant="action" disabled={disabled} onClick={() => compare(true)}>
                Compare runs
              </Button>
            )}
            {comparing && <StudioComparison history={history} close={() => compare(false)} />}
            {!history.length && <small>No tests yet.</small>}
            {history.map((run) => (
              <Disclosure
                key={run.number}
                label={`Run ${run.number} · ${agentNames[run.request.agent]} · ${run.delegate ? run.delegate + ' · ' : ''}${run.scenario ? run.scenario.name + ' · ' + scenarioResult(run) : run.status}`}
              >
                <div className="pub-body">
                  {run.parent && (
                    <small>
                      {run.delegate ? 'Delegated from' : 'Follow-up to'} run {run.parent}
                    </small>
                  )}
                  {run.scenario?.expected && <small>Expected text · {run.scenario.expected}</small>}
                  <strong>Request</strong>
                  <Preview request={run.request} />
                  {run.output && (
                    <>
                      <div className="line studio-tools">
                        <strong>Response</strong>
                        <CopyButton label="Copy Markdown" text={run.output} />
                      </div>
                      <div className="studio-result">
                        <AgentMarkdown text={run.output} />
                      </div>
                    </>
                  )}
                  {run.error && <Notice>{run.error}</Notice>}
                  {actions(run)}
                  <div className="line studio-tools">
                    <Button
                      variant="action"
                      disabled={disabled}
                      onClick={() => {
                        follow()
                        enter(run.input)
                        select('Playground')
                      }}
                    >
                      Reuse input
                    </Button>
                    {!example && !run.delegate && (
                      <Button
                        variant="action"
                        disabled={disabled || !ready || !run.input.trim()}
                        onClick={() => {
                          select('Playground')
                          start(run.input)
                        }}
                      >
                        Rerun with {agentNames[request.agent]}
                      </Button>
                    )}
                  </div>
                  {!example && !run.delegate && (
                    <small>
                      Reruns use this input with the current instructions, knowledge and memory. Workspace
                      tools stay off. Provider charges may apply.
                    </small>
                  )}
                </div>
              </Disclosure>
            ))}
            {!!history.length && (
              <Button variant="quiet" disabled={disabled} onClick={tests.clear}>
                Clear history
              </Button>
            )}
          </>
        )}
      </div>
    </Panel>
  )
}
