import { useEffect, useRef, useState } from 'react'
import { Button, Checkbox, Field, Modal, Select } from '../../design-system/primitives'
import { AgentPicker } from '../workspace/AgentPicker'
import { agentNames, defaultAgent } from '../workspace/agents'
import type { RecordItem } from '../../workspace'
import {
  applyCategory,
  batchSize,
  classificationRequest,
  classificationTitle,
  readSuggestions,
  workLabels,
  type Classifier,
  type WorkLabel,
} from './classification'
import './classify.css'

export type ClassificationActions = {
  classify: Classifier
  save: (item: RecordItem) => Promise<void>
}

type Props = ClassificationActions & { candidates: RecordItem[]; close: () => void }

export function ClassifyTasks({ candidates, classify, save, close }: Props) {
  const [rows] = useState(candidates)
  const [chosen, choose] = useState(() => new Set(rows.map((r) => r.id)))
  const [agent, pick] = useState(defaultAgent)
  const [suggestions, setSuggestions] = useState<Map<string, WorkLabel>>()
  const [progress, report] = useState('')
  const [error, fail] = useState('')
  const [saving, setSaving] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const live = new Map(candidates.map((r) => [r.id, r.updated]))
  const selected = rows.filter((r) => chosen.has(r.id) && live.get(r.id) === r.updated)
  const ready = selected.filter((r) => suggestions?.has(r.id) && suggestions.get(r.id) !== 'Unclassified')
  function dismiss() {
    if (saving) return
    request.current?.abort()
    close()
  }
  async function run() {
    if (!selected.length || request.current) return
    const controller = new AbortController()
    request.current = controller
    fail('')
    const result = new Map<string, WorkLabel>()
    try {
      for (let offset = 0; offset < selected.length; offset += batchSize) {
        const batch = selected.slice(offset, offset + batchSize)
        report('Classifying ' + (offset + 1) + '–' + (offset + batch.length) + ' of ' + selected.length + '…')
        const answer = await classify(classificationRequest(batch), agent, controller.signal)
        if (controller.signal.aborted) return
        const labels = readSuggestions(answer, batch.length)
        batch.forEach((r, i) => result.set(r.id, labels[i]))
      }
      setSuggestions(result)
    } catch (e) {
      if (!controller.signal.aborted) fail((e as Error).message)
    } finally {
      request.current = null
      report('')
    }
  }
  async function apply() {
    if (!suggestions || !ready.length || saving) return
    setSaving(true)
    fail('')
    let applied = 0
    try {
      for (const row of ready) {
        await save(applyCategory(row, suggestions.get(row.id)!))
        applied++
      }
      close()
    } catch (e) {
      fail(applied + ' of ' + ready.length + ' saved. ' + (e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const busy = !!progress || saving
  return (
    <Modal
      title="Classify engineering work"
      onClose={dismiss}
      busy={saving}
      footer={
        <>
          <Button variant="quiet" onClick={dismiss} disabled={saving}>
            {progress ? 'Stop' : 'Cancel'}
          </Button>
          {suggestions ? (
            <Button variant="primary" disabled={!ready.length || busy} onClick={apply}>
              {saving ? 'Saving…' : 'Apply labels (' + ready.length + ')'}
            </Button>
          ) : (
            <Button variant="primary" disabled={!selected.length || busy} onClick={run}>
              Classify {selected.length} {selected.length === 1 ? 'task' : 'tasks'}
            </Button>
          )}
        </>
      }
    >
      <div className="ia-classify">
        {suggestions ? (
          <p>
            Review the suggestions from {agentNames[agent]}. Unclassified tasks keep their existing labels.
          </p>
        ) : (
          <>
            <div className="line">
              Agent <AgentPicker value={agent} choose={pick} disabled={busy} label="Classification agent" />
            </div>
            <p>
              {agentNames[agent]} receives the selected titles below from both reporting periods. Your
              provider may process them externally. Review suggestions before saving.
            </p>
            {rows.length > 1 && (
              <Field className="line">
                <Checkbox
                  disabled={busy}
                  checked={chosen.size === rows.length}
                  indeterminate={!!chosen.size && chosen.size !== rows.length}
                  onChange={(e) => choose(new Set(e.target.checked ? rows.map((r) => r.id) : []))}
                />
                Select all
              </Field>
            )}
          </>
        )}
        {progress && <p role="status">{progress}</p>}
        {error && <p role="alert">{error}</p>}
        {rows.map((row) => {
          if (suggestions && !suggestions.has(row.id)) return null
          const stale = live.get(row.id) !== row.updated
          const title = classificationTitle(row)
          return (
            <div key={row.id} className="ia-task">
              {stale ? (
                <small>{title} · Updated</small>
              ) : suggestions ? (
                <>
                  <span>{title}</span>
                  <Select<WorkLabel>
                    label={'Category for ' + title}
                    disabled={saving}
                    value={suggestions.get(row.id)!}
                    options={workLabels.map((label) => ({ value: label, label }))}
                    onChange={(value) => setSuggestions(new Map(suggestions).set(row.id, value))}
                  />
                </>
              ) : (
                <Field className="line">
                  <Checkbox
                    checked={chosen.has(row.id)}
                    disabled={busy}
                    onChange={(e) => {
                      const next = new Set(chosen)
                      if (e.target.checked) next.add(row.id)
                      else next.delete(row.id)
                      choose(next)
                    }}
                  />
                  {title}
                </Field>
              )}
            </div>
          )
        })}
        {suggestions && (
          <Button
            variant="quiet"
            disabled={saving}
            onClick={() => {
              setSuggestions(undefined)
              fail('')
            }}
          >
            Back to selection
          </Button>
        )}
      </div>
    </Modal>
  )
}
