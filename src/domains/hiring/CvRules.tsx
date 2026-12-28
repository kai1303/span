import { useState, type ReactNode } from 'react'
import { FlaskConical, Plus, Trash2, X } from 'lucide-react'
import { Button, Field, Input, TextArea, Notice, Panel, Switcher } from '../../design-system/primitives'
import { AgentPicker } from '../workspace/AgentPicker'
import { agentNames, defaultAgent } from '../workspace/agents'
import { localScreen, priorities, rulesFor, screeningPlan, type Plan } from './screening'
import { sampleCv } from './sample'
import type { Position } from './model'
import { RuleList } from './RuleList'
import './screening.css'

export function CvRules({
  job,
  change,
  positionPicker,
}: {
  job: Position
  positionPicker?: ReactNode
  change: (plan?: Plan) => void
}) {
  const [index, select] = useState(-1)
  const [testing, test] = useState(false)
  const [cv, text] = useState(sampleCv)
  const { rules, method } = rulesFor(job)
  const selected = rules[index]
  const agent = method === 'manual' ? undefined : method
  const mode = agent ? 'Auto AI' : 'Manual'
  const valid = screeningPlan.safeParse({ rules, method }).success
  const preview =
    testing && valid && cv.trim()
      ? localScreen(
          cv,
          rules.map((r) => r.label.trim()),
          job,
          '',
        )
      : undefined
  const finding = preview?.findings[index]
  function update(patch: Partial<Plan['rules'][number]>) {
    change({ method, rules: rules.map((r, i) => (i === index ? { ...r, ...patch } : r)) })
  }
  function add() {
    if (rules.length >= 20) return
    change({ method, rules: [...rules, { label: '', detail: '', priority: 'Required' }] })
    select(rules.length)
  }
  function toggle() {
    test(!testing)
    select(-1)
  }
  return (
    <Panel className="hi-cv hi-cv-rules" aria-label="Define CV rules">
      <div className="line hi-tools hi-cv-heading">
        {!testing && positionPicker ? (
          positionPicker
        ) : (
          <div>
            <h2>{testing ? 'Test screening rules' : 'CV screening rules'}</h2>
            <small>
              {testing ? 'Local preview only. Nothing is sent or saved.' : job.title || 'New position'}
            </small>
          </div>
        )}
        <div className="line end hi-tools">
          <Button variant="pill" disabled={!testing && !valid} onClick={toggle}>
            <FlaskConical />
            {testing ? 'Back to rules' : 'Test rules'}
          </Button>
          {!testing && (
            <Button variant="pill" disabled={rules.length >= 20} onClick={add}>
              <Plus />
              Add rule
            </Button>
          )}
        </div>
      </div>
      {testing && (
        <div className="hi-rule-preview">
          <Field className="em-field">
            Sample CV text
            <TextArea
              rows={4}
              value={cv}
              maxLength={80000}
              onChange={(e) => text(e.target.value)}
              placeholder="Paste a sample CV to check names and aliases"
            />
          </Field>
          <div className="line hi-tools">
            <small role="status">
              {preview
                ? preview.findings.filter((f) => !!f.excerpt).length +
                  ' of ' +
                  rules.length +
                  ' terms mentioned. Check each excerpt for context.'
                : 'Enter sample text to see matches.'}
            </small>
            <Button variant="quiet" className="end" onClick={() => text(sampleCv)}>
              Restore sample
            </Button>
          </div>
        </div>
      )}
      {(!testing || preview) && (
        <RuleList rules={rules} index={index} select={select} report={preview}>
          {testing
            ? finding && (
                <Panel className="hi-cv-finding">
                  {finding.excerpt && <blockquote>{finding.excerpt}</blockquote>}
                  <small>
                    {selected.priority}
                    {selected.detail ? ' · ' + selected.detail : ''}
                  </small>
                  <div className="hi-cv-question">
                    <small>Interview question</small>
                    {finding.question}
                  </div>
                </Panel>
              )
            : selected && (
                <Panel className="hi-cv-finding" key={index}>
                  <div className="line hi-tools hi-rule-line">
                    <Field className="em-field hi-rule-name">
                      Rule name
                      <Input
                        autoFocus={!selected.label}
                        value={selected.label}
                        maxLength={160}
                        placeholder="e.g. Kubernetes"
                        onChange={(e) => update({ label: e.target.value })}
                      />
                    </Field>
                    <Switcher
                      fit
                      label="Rule priority"
                      options={priorities}
                      value={selected.priority}
                      onChange={(priority) => update({ priority })}
                    />
                    <Button
                      variant="quiet"
                      aria-label="Remove rule"
                      onClick={() => {
                        change({ method, rules: rules.filter((_, i) => i !== index) })
                        select(-1)
                      }}
                    >
                      <Trash2 />
                    </Button>
                    <Button variant="quiet" aria-label="Close rule editor" onClick={() => select(-1)}>
                      <X />
                    </Button>
                  </div>
                  <Field className="em-field">
                    Evidence to look for
                    <TextArea
                      rows={2}
                      maxLength={300}
                      value={selected.detail}
                      placeholder="e.g. Operated a production cluster and handled a failed rollout."
                      onChange={(e) => update({ detail: e.target.value })}
                    />
                  </Field>
                </Panel>
              )}
        </RuleList>
      )}
      {testing ? (
        <small>
          This preview checks terms and common aliases. AI review also considers the evidence instructions.
        </small>
      ) : (
        <>
          {!rules.length && (
            <small>Add a rule for each skill or example of experience you want to check.</small>
          )}
          {!valid && rules.length > 0 && <Notice>Give each rule a unique name to test or save it.</Notice>}
          <div className="line hi-tools hi-rule-footer">
            <h3>When a CV arrives</h3>
            <Switcher
              fit
              label="Screen new CVs"
              options={['Manual', 'Auto AI']}
              value={mode}
              onChange={(v) =>
                change({
                  rules,
                  method: v === 'Manual' ? 'manual' : defaultAgent(),
                })
              }
            />
            {agent && (
              <AgentPicker
                label="Automatic screening agent"
                value={agent}
                disabled={false}
                choose={(method) => change({ rules, method })}
              />
            )}
            {job.position.screening && (
              <Button
                className="end"
                variant="quiet"
                onClick={() => {
                  change(undefined)
                  select(-1)
                }}
              >
                Reset to job skills
              </Button>
            )}
          </div>
          {agent ? (
            <Notice>
              Saving enables automatic sharing. Adding a CV sends its text, these rules and the job
              description to {agentNames[agent]} and its provider. You review the evidence and decide the next
              step.
            </Notice>
          ) : (
            <small>You choose when to check each CV. Uploading or pasting a CV won’t start a review.</small>
          )}
        </>
      )}
    </Panel>
  )
}
