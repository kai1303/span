import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { relationshipLimit } from './scope'
import { example } from '../repository'
import { runAgent } from './architectureClient'
import { discoveryPrompt, expand, neighborhood } from './discovery'
import { exampleDiscovery } from './exampleArchitecture'
import type { Entry, Model } from './projection'
import type { Architecture } from './understanding'

export type Operations = {
  run: (label: string, work: (signal: AbortSignal) => Promise<void>) => Promise<boolean>
  store: (next: Architecture, signal: AbortSignal) => Promise<void>
  busy: boolean
}
type Result = { message: string; peers?: number[]; direct?: number[]; retry?: boolean }

export function useDiscovery({
  graph,
  model,
  symbols,
  focus,
  modelsOnly,
  moduleScope,
  symbol,
  run,
  store,
  busy,
}: Operations & {
  graph: Architecture
  model: Model
  symbols: Map<number, Entry>
  focus?: number
  modelsOnly: boolean
  moduleScope?: Entry
  symbol?: Entry
}) {
  const [enabled, enable] = useState(false)
  const [results, remember] = useState<Record<string, Result>>({})
  const active = useRef<AbortController | null>(null)
  // The view remounts for each repository, commit or full rebuild. A symbol can
  // be reached under different concepts, so include its parent in the key.
  const key = enabled && focus !== undefined ? focus + '/' + (symbol?.symbol?.id ?? '') : ''
  const full = graph.links.length >= relationshipLimit
  const result = key
    ? (results[key] ?? (full ? { message: 'Relationship limit reached.' } : undefined))
    : undefined

  useLayoutEffect(() => () => active.current?.abort(), [key])

  const discover = useEffectEvent(async () => {
    if (!key || focus === undefined || busy || result || active.current) return
    const local = new AbortController()
    active.current = local
    const saveResult = (value: Result) => remember((old) => ({ ...old, [key]: value }))
    await run('Discovering connections for ' + (symbol?.name ?? graph.nodes[focus].name), async (signal) => {
      const combined = AbortSignal.any([signal, local.signal])
      try {
        const input = neighborhood(graph, model, symbols, focus, symbol, modelsOnly, moduleScope)
        const response = example
          ? moduleScope
            ? '{"nodes":[],"links":[]}'
            : exampleDiscovery(graph, focus, input.sent, input.context.focusSymbol)
          : await runAgent(graph.agent, discoveryPrompt, input.context, combined)
        combined.throwIfAborted()
        const next = expand(graph, input, response)
        if (next === graph) {
          saveResult({ message: 'No new connections found.' })
          return
        }
        // Once a versioned save starts, finish it even if the user zooms elsewhere.
        await store(next, signal)
        const added = next.links.slice(graph.links.length)
        const peers = [...new Set(added.flatMap((l) => [l.from, l.to]))].filter((id) => id !== focus)
        peers.sort(
          (a, b) =>
            Number(next.nodes[b].kind === 'Domain model') - Number(next.nodes[a].kind === 'Domain model'),
        )
        const direct = peers.filter((id) =>
          next.links.some((l) => (l.from === focus && l.to === id) || (l.to === focus && l.from === id)),
        )
        const count = next.nodes
          .slice(graph.nodes.length)
          .filter((node) => node.kind === 'Domain model').length
        const models = count ? count + (count === 1 ? ' new domain model' : ' new domain models') + ' · ' : ''
        saveResult({
          message: models + (added.length === 1 ? '1 new relationship' : added.length + ' new relationships'),
          peers,
          direct,
        })
      } catch (error) {
        if (!local.signal.aborted)
          saveResult({
            message: signal.aborted ? 'Discovery stopped.' : (error as Error).message,
            retry: true,
          })
      }
    })
    active.current = null
  })
  useEffect(() => {
    if (!key || busy || result || full) return
    const timer = window.setTimeout(() => void discover(), 400)
    return () => clearTimeout(timer)
  }, [key, busy, result, full])

  function retry() {
    remember((old) => {
      const next = { ...old }
      delete next[key]
      return next
    })
  }
  return { enabled, enable, result, retry }
}
