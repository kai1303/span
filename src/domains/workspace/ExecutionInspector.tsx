import { useState } from 'react'
import { ArrowUpRight, Database, FileCheck, GitBranch, Workflow } from 'lucide-react'
import { Anchor, ConnectionMap, Notice, Panel, Pill } from '../../design-system'
import { agentNames } from './agents'
import { AgentIcon } from './AgentPicker'
import { describe, type WorkflowNode, mappingFields, type Automation, type ExecutionStep } from './automation'
import { sources } from './syncReview'
import { WorkflowSteps } from './WorkflowSteps'
import { stamp } from './Automations'

function duration(ms: number) {
  return ms ? ms.toLocaleString() + ' ms' : '<1 ms'
}

// Use only the recorded steps. The saved configuration may have changed since the run.
function Trace({ trace }: { trace: ExecutionStep[] }) {
  const [selected, pick] = useState(() =>
    String(
      Math.max(
        0,
        trace.findIndex((s) => s.error),
      ),
    ),
  )
  const index = Number(selected)
  const step = trace[index]
  const positions: Record<string, [number, number]> = {}
  const nodes = trace.map((s, i) => {
    positions[i] = [trace.length === 1 ? 335 : 10 + (650 * i) / (trace.length - 1), 120]
    const label = s.step === 'Condition' ? s.output : s.step
    const icon = s.agent ? (
      <AgentIcon id={s.agent} />
    ) : s.step === 'Condition' ? (
      <GitBranch />
    ) : s.step === 'Sources' ? (
      <Database />
    ) : s.step === 'Output' ? (
      <FileCheck />
    ) : (
      <Workflow />
    )
    return {
      id: String(i),
      label,
      compactLabel: s.step === 'Second pass' ? 'Second' : label,
      caption: (s.error ? 'Failed · ' : '') + duration(s.ms),
      hint: s.step + ' · ' + s.output + ' · ' + duration(s.ms),
      signal: s.error ? ('error' as const) : ('active' as const),
      icon,
      targets: i + 1 < trace.length ? [String(i + 1)] : [],
    }
  })
  return (
    <div role="region" aria-label="Execution steps" className="pub-body">
      <div className="auto-map-frame">
        <ConnectionMap
          label="Executed path"
          positions={positions}
          sources={[{ ...nodes[0], state: 'connected', flowing: false }]}
          steps={nodes.slice(1, -1)}
          destinations={nodes.length > 1 ? nodes.slice(-1) : []}
          onSelect={pick}
          selected={selected}
        />
        <div className="line auto-map-foot">
          <small>
            {trace.length} steps · {duration(trace.reduce((n, s) => n + s.ms, 0))} measured
          </small>
          <small>Select a step for details</small>
        </div>
      </div>
      <Panel className="pub-body pub-preview" aria-live="polite">
        <div className="line pub-target">
          <strong>
            {index + 1}. {step.step}
            {step.agent && ' · ' + agentNames[step.agent]}
          </strong>
          <Pill>{duration(step.ms)}</Pill>
        </div>
        {step.profile && <small>{step.profile}</small>}
        <div>
          {step.input} → {step.output}
        </div>
        {step.sources?.map((row) => (
          <small key={row.app}>
            {sources[row.app]?.name ?? row.app} · {row.error ?? row.count}
          </small>
        ))}
        {!!step.fields?.length && (
          <small>Mapped · {step.fields.map((key) => mappingFields[key]).join(', ')}</small>
        )}
        {step.findings?.map((title, n) => (
          <small key={n}>{title}</small>
        ))}
        {step.error && <Notice>{step.error}</Notice>}
      </Panel>
    </div>
  )
}

function PlannedSteps({ rule }: { rule: Automation }) {
  const [selected, choose] = useState<WorkflowNode>('trigger')
  const { config } = rule
  const details = {
    trigger: describe(config),
    sources: config.sources.map((s) => sources[s.id].name).join(', '),
    agent: agentNames[config.agent] + ' · ' + config.instructions,
    branch: config.branch?.profile.name,
    otherwise: config.branch?.otherwise?.name ?? 'Keep first result',
    output: config.briefing ? 'Briefing' : 'Review suggestions',
  }
  return (
    <div className="auto-map-frame">
      <WorkflowSteps config={config} selected={selected} choose={choose} />
      <div className="line auto-map-foot">
        <small>Planned · {details[selected]}</small>
      </div>
    </div>
  )
}

export function ExecutionInspector({
  rule,
  running,
  stage,
  error,
}: {
  rule?: Automation
  running: boolean
  stage: string
  error: string
}) {
  if (error) return <Notice role="alert">{error}</Notice>
  if (!rule) return <Notice>Choose a saved workflow to inspect its latest run.</Notice>
  if (running)
    return <Notice role="status">{stage || 'Running'}… The path will appear when the run finishes.</Notice>
  if (!rule.last)
    return (
      <div className="pub-body auto-detail">
        <Notice>
          {rule.approval ? 'Waiting for approval. ' : ''}No recorded run for {rule.config.name}. Run it from
          Overview to see the executed path.
        </Notice>
        <PlannedSteps rule={rule} />
      </div>
    )
  return (
    <div role="region" className="pub-body auto-detail" aria-label="Execution inspector">
      <small>
        Latest run · {stamp(rule.last.at)} · {rule.last.added} added to AI sync review
      </small>
      {!!rule.last.trace?.length ? (
        <Trace key={rule.last.at} trace={rule.last.trace} />
      ) : (
        <small>This report has no recorded steps.</small>
      )}
      {rule.last.secondProfile && <small>Second pass · {rule.last.secondProfile}</small>}
      {rule.last.error && <div className="ai-warning">{rule.last.error}</div>}
      {!rule.last.error && !rule.last.items.length && <div>No new findings.</div>}
      {rule.last.items.map((item, i) => (
        <article className="pub-preview auto-finding" key={i}>
          <div>
            <Pill tone="accent">{item.kind}</Pill> <strong>{item.title}</strong>
          </div>
          <div>{item.detail}</div>
          {item.evidence.map((e, n) => (
            <small key={n}>
              {sources[e.app].name} ·{' '}
              {e.url ? (
                <Anchor href={e.url} target="_blank" rel="noreferrer">
                  {e.title}
                  <ArrowUpRight />
                </Anchor>
              ) : (
                e.title
              )}
            </small>
          ))}
        </article>
      ))}
    </div>
  )
}
