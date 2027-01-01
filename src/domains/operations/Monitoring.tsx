import { createContext, useContext, useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { RecordItem } from '../../workspace'
import type { Feed } from '../workspace/appConnections'
import { example, endpoint } from '../workspace/repository'
import { isContributor } from '../workspace/identity'
import { sampleFleet } from './sampleFleet'
import { paymentDrillTopology } from './sampleInfrastructure'
import { topology, fleetTopology, type FleetSnapshot, type Topology } from './infrastructure'

const idle = topology([], { status: 'disabled' }, undefined, 0)
const initial = example || isContributor ? idle : topology([], { status: 'loading' }, undefined, 0)
const Context = createContext<Topology>(idle)
export function useInfrastructure() {
  return useContext(Context)
}

export const InfrastructureProvider = Context.Provider
export function useMonitoring(
  items: RecordItem[],
  revision: number | undefined,
  reload: () => unknown,
  demoTime: number | undefined,
  claims?: import('../workspace/knowledge').Claim[],
) {
  const [sample, set] = useState<{ snapshot: FleetSnapshot; grafana?: Feed; now: number }>()
  const reconcile = useEffectEvent((serverRevision: number) => {
    if (revision !== undefined && serverRevision > revision) void reload()
  })
  useEffect(() => {
    if (example || isContributor) return
    let pending: AbortController | undefined
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      clearTimeout(timer)
      pending?.abort()
      const controller = (pending = new AbortController())
      const read = async (path: string) => {
        const response = await fetch(endpoint + path, {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        })
        if (!response.ok) throw Error()
        return response.json()
      }
      let delay = 30000
      try {
        const snapshot = await read('/infrastructure')
        if (!['ready', 'loading', 'disabled', 'unavailable'].includes(snapshot?.status)) throw Error()
        if (!controller.signal.aborted && snapshot.status === 'ready' && snapshot.revision)
          reconcile(snapshot.revision)
        if (snapshot.status === 'loading') delay = 1200
        const feeds =
          snapshot.status === 'ready'
            ? await read('/integrations/apps/feeds/insights').catch(() => undefined)
            : undefined
        if (!feeds && snapshot.status === 'ready')
          for (const scope of snapshot.scopes ?? [snapshot])
            if (scope.status === 'ready') scope.missing.push('Grafana feed')
        const grafana = feeds?.grafana
        if (!controller.signal.aborted) set({ snapshot, grafana, now: Date.now() })
      } catch {
        if (!controller.signal.aborted) set({ snapshot: { status: 'unavailable' }, now: Date.now() })
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, delay)
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('span-infrastructure-change', refresh)
    return () => {
      pending?.abort()
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('span-infrastructure-change', refresh)
    }
  }, [])
  return useMemo(() => {
    if (example && !isContributor && demoTime !== undefined) {
      const scenario = new URLSearchParams(location.search).get('infra')
      const drill =
        scenario === 'expanded' ||
        scenario === 'cascade' ||
        scenario === 'stabilized' ||
        scenario === 'verified'
          ? sampleFleet(items, demoTime, scenario === 'expanded' ? undefined : scenario)
          : paymentDrillTopology(items, demoTime)
      if (drill) return { ...drill, claims, enabled: true }
    }
    const data = !sample ? initial : fleetTopology(items, sample.snapshot, sample.grafana, sample.now)
    return { ...data, claims }
  }, [items, sample, claims, demoTime])
}
