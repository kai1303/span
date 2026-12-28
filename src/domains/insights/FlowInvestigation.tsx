import { useEffect, useRef, useState } from 'react'
import { Button, Modal } from '../../design-system'
import { AgentPicker } from '../workspace/AgentPicker'
import { agentNames, defaultAgent } from '../workspace/agents'
import type { Classifier } from './classification'
import type { flowRequest } from './flowRequest'

export function FlowInvestigation({
  payload,
  ask,
  close,
  draft,
}: {
  payload: ReturnType<typeof flowRequest>
  ask: Classifier
  close: () => void
  draft: (body: string) => void
}) {
  const [snapshot] = useState(payload)
  const [agent, pick] = useState(defaultAgent)
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState('')
  const [error, fail] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  function cancel() {
    request.current?.abort()
    close()
  }
  async function run() {
    if (request.current) return
    const c = new AbortController()
    request.current = c
    fail('')
    setBusy(true)
    try {
      const result = (await ask(snapshot, agent, c.signal)).trim()
      if (!result) throw Error('No recommendation returned. Try again.')
      if (!c.signal.aborted) setAnswer(result)
    } catch (e) {
      if (!c.signal.aborted) fail((e as Error).message)
    } finally {
      request.current = null
      setBusy(false)
    }
  }
  const { from, to, current, completedTasks } = snapshot.context
  return (
    <Modal
      title="Investigate flow"
      onClose={cancel}
      footer={
        <>
          <Button variant="quiet" onClick={cancel}>
            {busy ? 'Stop' : 'Close'}
          </Button>
          {answer ? (
            <Button
              variant="primary"
              onClick={() => {
                close()
                draft('Flow review · ' + from + ' – ' + to + '\n\n' + answer)
              }}
            >
              Draft follow-up
            </Button>
          ) : (
            <Button variant="primary" disabled={busy} onClick={run}>
              {busy ? 'Investigating…' : 'Run investigation'}
            </Button>
          )}
        </>
      }
    >
      <div className="fi-analysis">
        <p>
          {from} – {to} · {current.merged} merged PRs · {completedTasks} completed tasks
        </p>
        {answer ? (
          <>
            <small>{agentNames[agent]} · Verify this suggestion against the evidence</small>
            <div className="fi-answer" role="status">
              {answer}
            </div>
          </>
        ) : (
          <>
            <div className="line">
              Agent <AgentPicker value={agent} choose={pick} disabled={busy} label="Investigation agent" />
            </div>
            <p>
              {agentNames[agent]} receives aggregate timings, counts and dates for this selection and the
              previous period. Your provider may process them externally. Titles, names and identifiers stay
              local.
            </p>
            {busy && <p role="status">Checking bottlenecks and possible improvements…</p>}
            {error && <p role="alert">{error}</p>}
          </>
        )}
      </div>
    </Modal>
  )
}
