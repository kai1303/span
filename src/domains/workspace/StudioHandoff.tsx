import { useState } from 'react'
import { Button, Disclosure, Field, Modal, Select, TextArea } from '../../design-system'
import { agentNames } from './agents'
import type { Profiles } from './agentProfiles'
import { handoff } from './studioFeatures'
import { bounded, requestText, type TestRun, type TestJob } from './studioRequests'

export function StudioHandoff({
  source,
  targets,
  close,
  send,
}: {
  source: TestRun
  targets: Profiles
  close: () => void
  send: (job: TestJob) => void
}) {
  const [id, select] = useState(Object.keys(targets)[0])
  const [task, enter] = useState('')
  const [excerpt, edit] = useState(bounded(source.output, 4000))
  const target = targets[id]
  if (!target) return null
  const job = handoff(source, target, task, excerpt)
  return (
    <Modal
      title="Delegate response"
      onClose={close}
      footer={
        <>
          <Button variant="quiet" onClick={close}>
            Back
          </Button>
          <Button variant="primary" disabled={!task.trim() || !excerpt.trim()} onClick={() => send(job)}>
            Send to {target.name}
          </Button>
        </>
      }
    >
      <div className="pub-body auto-editor">
        <Select
          label="Receiving agent"
          value={id}
          options={Object.entries(targets).map(([value, p]) => ({
            value,
            label: p.name + ' · ' + agentNames[p.agent],
          }))}
          onChange={select}
        />
        <Field className="auto-field">
          Task for this agent
          <TextArea
            rows={3}
            maxLength={4000}
            value={task}
            onChange={(e) => enter(e.target.value)}
            placeholder="What should this agent do?"
          />
        </Field>
        <Field className="auto-field">
          Response excerpt · Run {source.number}
          <TextArea rows={6} maxLength={4000} value={excerpt} onChange={(e) => edit(e.target.value)} />
        </Field>
        <small>
          Review the excerpt for private details. Up to 4,000 characters go to {agentNames[target.agent]} with
          the receiving agent’s instructions and your task. Tools are off. Provider charges may apply.
        </small>
        <Disclosure label="Preview handoff">
          <div className="studio-result">{requestText(job.request)}</div>
        </Disclosure>
        <small>
          The result stays in this agent’s history. The receiving profile, memory and history stay unchanged.
        </small>
      </div>
    </Modal>
  )
}
