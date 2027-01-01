import { useMemo, useState } from 'react'
import { Button, Modal, Select } from '../../../design-system'
import { agentNames, type AgentId } from '../agents'
import { AgentPicker } from '../AgentPicker'
import { example } from '../repository'
import { planScan } from './repositoryScan'
import { moduleInput } from './moduleAnalysis'
import type { Model } from './projection'
import type { Architecture } from './understanding'

export function ModuleAnalysis({
  model,
  graph,
  initial,
  close,
  analyze,
  analyzeAll,
}: {
  model: Model
  graph: Architecture
  initial: string
  close: () => void
  analyzeAll: (agent: AgentId) => void
  analyze: (id: string, input: ReturnType<typeof moduleInput>, agent: AgentId) => void
}) {
  const [id, pick] = useState(initial)
  const [pages, setPages] = useState([0])
  const offset = pages.at(-1)!
  const [agent, choose] = useState(graph.agent)
  const sample = useMemo(() => {
    try {
      return id === 'all' ? planScan(graph, model) : moduleInput(graph, model, id, offset)
    } catch (error) {
      return (error as Error).message
    }
  }, [model, graph, id, offset])
  return (
    <Modal
      title="Smart analyze"
      onClose={close}
      footer={
        <>
          <Button variant="quiet" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={typeof sample === 'string'}
            onClick={() => {
              if (typeof sample === 'string') return
              if ('pages' in sample) analyzeAll(agent)
              else analyze(id, sample, agent)
            }}
          >
            {id === 'all' ? 'Analyze all modules' : 'Analyze module'}
          </Button>
        </>
      }
    >
      <div className="cg-editor">
        <p>Choose a module to map its domain models and the fields that connect them.</p>
        <Select
          label="Module"
          value={id}
          options={[
            { value: 'all', label: 'All modules' },
            ...model.layers.Modules.map((m) => ({ value: m.id, label: m.name })),
          ]}
          onChange={(value) => {
            pick(value)
            setPages([0])
          }}
        />
        {typeof sample === 'string' ? (
          <small role="status">{sample}</small>
        ) : (
          <>
            {'pages' in sample ? (
              <>
                <small role="status">
                  {sample.modules} modules · {sample.declarations} declarations · {sample.empty} modules
                  without eligible declarations
                </small>
                <p>
                  {sample.pages.length} module requests, then additional requests to find links across
                  modules. The second pass depends on how many models the agent finds.
                </p>
                <p>Span saves each validated batch. You can stop and resume while this map stays open.</p>
              </>
            ) : (
              <>
                <small role="status">
                  Declarations {offset + 1}–{offset + sample.sent.size} of {sample.total} ·{' '}
                  {sample.context.known.length} known models in this sample
                </small>
                {sample.sent.size < sample.total && (
                  <div className="line">
                    <Button variant="quiet" disabled={!offset} onClick={() => setPages(pages.slice(0, -1))}>
                      Previous sample
                    </Button>
                    <Button
                      variant="quiet"
                      disabled={offset + sample.sent.size >= sample.total}
                      onClick={() => setPages([...pages, offset + sample.sent.size])}
                    >
                      Next sample
                    </Button>
                  </div>
                )}
              </>
            )}
            {!example && !graph.nodes.length && (
              <AgentPicker label="Analysis agent" value={agent} choose={choose} disabled={false} />
            )}
            <p>
              {example
                ? 'This example runs offline.'
                : agentNames[agent] +
                  ' receives module names, relative paths, declaration and field metadata, and model names and pairs. Requests may use your quota. Source bodies and owners stay local.'}
            </p>
            {id !== 'all' && (
              <p>
                Span saves inferred models and relationships alongside the existing map. Each model link must
                cite a field on its source.
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
