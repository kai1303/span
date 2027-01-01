import { useEffect, useMemo, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button, Field, LoadingIndicator, Modal, Notice, Switcher, Toggle } from '../../../design-system'
import { agentNames, defaultAgent, type AgentId } from '../agents'
import { AgentPicker } from '../AgentPicker'
import { example } from '../repository'
import { codeIndex } from './client'
import { architectureRecord, runAgent, type RecordState } from './architectureClient'
import { snapshot, instructions, decodeMap, type Architecture } from './understanding'
import { ModuleAnalysis } from './ModuleDialog'
import { moduleInput, modulePrompt, addModuleModels } from './moduleAnalysis'
import { beginScan, runScan, retryScan, scanCounts, type Scan } from './repositoryScan'
import { exampleMap, exampleModule, exampleRelationships } from './exampleArchitecture'
import { codeModel } from './projection'
import { codeLink, type CodeGraph } from './graph'
import { Explorer } from './Explorer'
import { ArchitectureView } from './ArchitectureView'
import './architecture.css'

export function Intelligence({ initial, repo, query }: { initial: CodeGraph; repo: string; query?: string }) {
  const [graph, setGraph] = useState(initial)
  const model = useMemo(() => codeModel(graph), [graph])
  const params = new URLSearchParams(query)
  const domainOnly = params.get('level') === 'Models'
  const [record, setRecord] = useState<RecordState | undefined>(() => {
    if (!example) return
    if (!domainOnly && params.get('level') !== 'Architecture') return { tag: '', version: 0, saved: null }
    const map = decodeMap(exampleMap(), snapshot(graph, model), 'codex', graph.commit)
    return { tag: '', version: 1, saved: { graph: map, anchors: {}, fingerprints: {} } }
  })
  const [paused, pause] = useState<{ scan: Scan; provider: AgentId; version: number; commit: string }>()
  const [summary, setSummary] = useState<{
    message: string
    scan: Scan
    provider: AgentId
    version: number
  }>()
  const [moduleId, selectModule] = useState<string>()
  const [moduleResult, showResult] = useState<{ id: string; message: string }>()
  const [error, report] = useState('')
  const [setup, configure] = useState(false)
  const [agent, choose] = useState(() => (example ? ('codex' as const) : defaultAgent()))
  const [status, progress] = useState('')
  const [watch, follow] = useState(false)
  const [auto, enable] = useState(false)
  const [generation, bump] = useState(0)
  const request = useRef<AbortController | null>(null)
  const focusAfterZoom = useRef<string | { from: string; to: string } | null>(null)
  const saved = record?.saved
  const current = saved?.graph.commit === graph.commit ? saved.graph : undefined
  const architecture =
    !!current &&
    (domainOnly || (!params.has('level') && !params.has('file')) || params.get('level') === 'Architecture')
  const busy = !!status
  const crossOnly = domainOnly && params.get('module') === 'across'
  const scoped = domainOnly ? model.entries.get(params.get('module') ?? '') : undefined
  const peer = model.entries.get(params.get('with') ?? '')
  const pair =
    scoped?.level === 'Modules' && peer?.level === 'Modules' && scoped !== peer
      ? { left: scoped, right: peer }
      : undefined
  const moduleScope = !pair && scoped?.level === 'Modules' ? scoped : undefined
  const selected = model.entries.get(params.get('node') ?? params.get('scope') ?? '')
  const selectedModule = selected && model.entries.get('module:' + selected.folder)
  const baseline: Architecture = current ?? { agent, commit: graph.commit, sampled: 0, nodes: [], links: [] }
  function openModule(id?: string, name?: string, peerId?: string) {
    const query = new URLSearchParams({ repo, level: 'Models' })
    if (id) query.set('module', id)
    if (name) query.set('model', name)
    if (peerId) query.set('with', peerId)
    location.hash = '#/code-intelligence?' + query
  }
  function smartAnalyze() {
    const target = moduleScope ?? (selectedModule?.level === 'Modules' ? selectedModule : undefined)
    selectModule(target?.id ?? 'all')
  }
  async function analyzeAll(provider: AgentId, scan = beginScan(baseline, model)) {
    if (!record || busy) return
    selectModule(undefined)
    showResult(undefined)
    setSummary(undefined)
    pause(undefined)
    let latest = record
    const base = { ...baseline, agent: provider }
    const ok = await run('Analyzing all modules', async (signal) => {
      const next = await runScan(
        scan,
        base,
        model,
        signal,
        async (prompt, context, map) => {
          if (!example) return runAgent(provider, prompt, context, signal)
          if (context.task === 'cross-module-relationships') return exampleRelationships(map)
          return exampleModule(map, new Set(context.symbols.map((s) => s[0])))
        },
        async (next) => {
          latest = await writeRecord(next, signal, latest)
          choose(provider)
        },
        progress,
      )
      const notes = [
        scan.limit ? 'Map limit reached' : scan.retry ? 'Retried samples' : 'All modules',
        scanCounts(scan, next),
      ]
      if (scan.rejected.length) notes.push(scan.rejected.length + ' rejected samples')
      setSummary({ message: notes.join(' · '), scan, provider, version: latest.version })
      if (next.nodes.length) openModule()
    })
    if (!ok) pause({ scan, provider, version: latest.version, commit: base.commit })
  }
  async function analyzeModule(id: string, input: ReturnType<typeof moduleInput>, provider: AgentId) {
    selectModule(undefined)
    showResult(undefined)
    const base = { ...baseline, agent: provider }
    const ok = await run('Analyzing ' + input.context.module, async (signal) => {
      const response = example
        ? exampleModule(base, input.sent)
        : await runAgent(provider, modulePrompt, input.context, signal)
      signal.throwIfAborted()
      const next = addModuleModels(base, input, response)
      if (next !== base) {
        await store(next, signal)
        choose(provider)
      }
      const count = next.nodes.length - base.nodes.length
      const links = next.links.length - base.links.length
      showResult({
        id,
        message:
          input.context.module +
          ' · ' +
          (count || links
            ? count +
              (count === 1 ? ' new model' : ' new models') +
              ' · ' +
              links +
              (links === 1 ? ' new relationship' : ' new relationships')
            : 'No new models or relationships found in this sample.'),
      })
      if (next.nodes.length) openModule(id)
    })
    if (!ok) showResult(undefined)
  }

  useEffect(() => {
    const abort = new AbortController()
    if (!example)
      architectureRecord(repo, abort.signal)
        .then((data) => {
          if (!abort.signal.aborted) {
            setRecord(data)
            if (data.saved) choose(data.saved.graph.agent)
          }
        })
        .catch((e) => {
          if (!abort.signal.aborted) report(e.message)
        })
    return () => {
      abort.abort()
      request.current?.abort()
    }
  }, [repo])

  function view(name: 'Architecture' | 'Domain models' | 'Implementation') {
    location.hash =
      codeLink(repo) +
      '&level=' +
      (name === 'Domain models' ? 'Models' : name === 'Architecture' ? 'Architecture' : 'Modules')
  }

  async function run(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return false
    const controller = new AbortController()
    request.current = controller
    progress(label)
    report('')
    try {
      await work(controller.signal)
      return !controller.signal.aborted
    } catch (e) {
      if (!controller.signal.aborted) report((e as Error).message || 'The agent did not finish. Try again.')
      follow(false)
      return false
    } finally {
      progress('')
      request.current = null
    }
  }
  async function store(next: Architecture, signal: AbortSignal) {
    await writeRecord(next, signal, record!)
  }
  async function writeRecord(next: Architecture, signal: AbortSignal, previous: RecordState) {
    signal.throwIfAborted()
    progress('Saving architecture')
    const updated = example
      ? { version: previous.version + 1, tag: '', saved: { graph: next, anchors: {}, fingerprints: {} } }
      : await architectureRecord(repo, signal, { record: previous, graph: next })
    signal.throwIfAborted()
    setRecord(updated)
    return updated
  }
  async function build(index: CodeGraph, signal: AbortSignal, provider: AgentId) {
    const input = snapshot(index, index === graph ? model : codeModel(index), saved ?? undefined)
    const response = example ? exampleMap() : await runAgent(provider, instructions, input.context, signal)
    signal.throwIfAborted()
    const next = decodeMap(response, input, provider, index.commit)
    if (example && current)
      next.nodes = next.nodes.map((n, i) => (current.nodes[i]?.confirmed ? current.nodes[i] : n))
    await store(next, signal)
    setGraph(index)
    bump((n) => n + 1)
  }
  async function start() {
    configure(false)
    follow(false)
    const ok = await run(
      example ? 'Opening example map' : 'Mapping repository with ' + agentNames[agent],
      async (signal) => {
        const index = example ? graph : await codeIndex(repo, signal)
        await build(index, signal, agent)
      },
    )
    if (ok) {
      follow(auto && !example)
      view('Architecture')
    }
  }

  useEffect(() => {
    if (!watch || example || busy || setup || moduleId || !current) return
    const check = new AbortController()
    let checking = false
    const timer = window.setInterval(async () => {
      if (document.hidden || request.current || checking) return
      checking = true
      try {
        const index = await codeIndex(repo, check.signal)
        if (!check.signal.aborted && index.commit !== graph.commit) {
          await run('Updating architecture for ' + index.commit.slice(0, 8), (signal) =>
            build(index, signal, current.agent),
          )
        }
      } catch (e) {
        if (!check.signal.aborted) {
          follow(false)
          report((e as Error).message)
        }
      } finally {
        checking = false
      }
    }, 60000)
    return () => {
      clearInterval(timer)
      check.abort()
    }
  }, [watch, busy, setup, moduleId, graph, repo, record, agent])

  return (
    <>
      <div className="line cg-analysis">
        {current && (
          <Switcher
            label="Code perspective"
            fit
            value={domainOnly ? 'Domain models' : architecture ? 'Architecture' : 'Implementation'}
            options={['Architecture', 'Domain models', 'Implementation'] as const}
            onChange={view}
          />
        )}
        {!current && saved && (
          <small>Saved map covers {saved.graph.commit.slice(0, 8)}. Update for the current commit.</small>
        )}
        {record && !busy && model.layers.Modules.length > 0 && (!saved || current) && (
          <Button variant="action" onClick={smartAnalyze}>
            <Sparkles />
            Smart analyze
          </Button>
        )}
        {watch && (
          <Button
            variant="quiet"
            onClick={() => {
              follow(false)
              enable(false)
            }}
          >
            Stop watching
          </Button>
        )}
        {busy ? (
          <>
            <LoadingIndicator label={status} />
            <small aria-hidden="true">{status}</small>
            {status !== 'Saving architecture' && (
              <Button variant="quiet" onClick={() => request.current?.abort()}>
                Stop
              </Button>
            )}
          </>
        ) : (
          <Button
            variant={current ? 'quiet' : 'primary'}
            disabled={!record || !model.layers.Symbols.length}
            onClick={() => {
              if (example) void start()
              else {
                enable(watch)
                configure(true)
              }
            }}
          >
            <Sparkles />
            {saved ? 'Update architecture' : 'Understand repository'}
          </Button>
        )}
        {!current && !saved && (
          <small>
            {example
              ? 'Preview an offline example of the agent’s architecture map.'
              : 'Discover concepts and workflows with a read-only agent.'}
          </small>
        )}
      </div>
      {moduleId && (
        <ModuleAnalysis
          key={moduleId}
          model={model}
          graph={baseline}
          initial={moduleId}
          close={() => selectModule(undefined)}
          analyze={analyzeModule}
          analyzeAll={analyzeAll}
        />
      )}
      {!busy && paused && paused.version === record?.version && paused.commit === graph.commit && (
        <div className="line cg-discoveries" role="status">
          <small>Analysis paused · {scanCounts(paused.scan, baseline)}</small>
          <Button variant="action" onClick={() => void analyzeAll(paused.provider, paused.scan)}>
            Resume analysis
          </Button>
          <Button variant="quiet" onClick={() => pause(undefined)}>
            Dismiss
          </Button>
        </div>
      )}
      {summary && summary.version === record?.version && (
        <>
          <div className="line cg-discoveries" role="status">
            <small>{summary.message}</small>
            {summary.scan.cross > 0 && !crossOnly && (
              <Button variant="quiet" onClick={() => openModule('across')}>
                View across modules
              </Button>
            )}
            {summary.scan.rejected.length > 0 && (
              <Button
                variant="action"
                disabled={busy}
                onClick={() => void analyzeAll(summary.provider, retryScan(baseline, model, summary.scan))}
              >
                Retry rejected samples
              </Button>
            )}
            <Button variant="quiet" onClick={() => setSummary(undefined)}>
              Dismiss
            </Button>
          </div>
          {!!summary.scan.rejected.length && <Notice>{summary.scan.rejected.join(' · ')}</Notice>}
        </>
      )}
      {moduleResult && (!current || moduleResult.id === moduleScope?.id) && (
        <div className="line cg-discoveries" role="status">
          <small>{moduleResult.message}</small>
          <Button variant="quiet" onClick={() => showResult(undefined)}>
            Dismiss
          </Button>
        </div>
      )}
      {error && <Notice role="alert">{error}</Notice>}
      {architecture && current ? (
        <ArchitectureView
          key={JSON.stringify([
            generation,
            domainOnly,
            params.get('module'),
            params.get('with'),
            params.get('model'),
            params.get('impact'),
          ])}
          moduleScope={moduleScope}
          pair={pair}
          flatModels={params.get('module') === 'models'}
          crossOnly={crossOnly}
          focusAfterZoom={focusAfterZoom}
          openModule={(id, name, peerId) => {
            if (document.activeElement?.matches(':focus-visible')) {
              focusAfterZoom.current = id
                ? 'first'
                : pair
                  ? { from: pair.left.id, to: pair.right.id }
                  : (moduleScope?.id ?? 'first')
            }
            openModule(id, name, peerId)
          }}
          domainOnly={domainOnly}
          initialModel={params.get('model')}
          initialImpact={params.get('impact') === '1'}
          graph={current}
          repo={repo}
          model={model}
          busy={busy}
          run={run}
          store={store}
        />
      ) : (
        <Explorer repo={repo} graph={graph} model={model} query={query} architecture={current} />
      )}
      {setup && (
        <Modal
          title={saved ? 'Update architecture' : 'Understand repository'}
          onClose={() => configure(false)}
          footer={
            <>
              <Button variant="quiet" onClick={() => configure(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void start()}>
                <Sparkles />
                Build architecture
              </Button>
            </>
          }
        >
          <div className="cg-editor">
            <AgentPicker label="Architecture agent" value={agent} choose={choose} disabled={false} />
            <p>
              {agentNames[agent]} receives a sample of relative paths, symbol names, calls, imports,
              documentation headings and prior concept names for this checkout. The provider may process these
              remotely and use your quota. Source bodies are excluded.
            </p>
            <p>
              Span saves the map locally for this workspace. Questions send the map and your question to the
              same agent.
            </p>
            <Field className="line">
              <Toggle checked={auto} onChange={(e) => enable(e.target.checked)} />
              Update automatically on new commits
            </Field>
            <small>
              Checks HEAD once a minute while this page is visible. Each change can start a new agent request.
            </small>
          </div>
        </Modal>
      )}
    </>
  )
}
