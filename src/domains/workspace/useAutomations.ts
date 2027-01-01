import type { WorkflowVersion } from './workflowSnapshots'
import { useEffect, useState, useCallback, useRef } from 'react'
import type { Config, Listing } from './automation'
import { endpoint, example } from './repository'
import type { AgentProfile } from './agentProfiles'
import type { ProfileUpdate } from './studioRequests'
import { sampleAutomations, sampleStudio, sampleWorkflowVersions } from './sampleAutomations'

const base = endpoint + '/ai-sync/automations'
export async function loadWorkflowVersions(id: string, signal: AbortSignal): Promise<WorkflowVersion[]> {
  if (example) return sampleWorkflowVersions(id).versions
  const response = await fetch(base + '/' + encodeURIComponent(id) + '/versions', {
    signal,
    cache: 'no-store',
  })
  const data = response.headers.get('content-type')?.includes('json') ? await response.json() : null
  if (!response.ok || data?.id !== id || !Array.isArray(data.versions) || !data.versions.length) {
    throw Error(data?.title || 'Could not load versions. Check the local Span API.')
  }
  return data.versions
}

export async function loadStudio(
  id: string,
  signal: AbortSignal,
): Promise<ProfileUpdate & { version: number }> {
  if (example) return sampleStudio(id)
  const response = await fetch(base + '/profiles/' + encodeURIComponent(id), { signal, cache: 'no-store' })
  const data = await response.json()
  if (!response.ok || !data?.profile || !Array.isArray(data?.studio?.history)) {
    throw Error(data?.title || 'Could not load agent data. Check the local Span API.')
  }
  return data
}

async function request(path = '', options?: RequestInit) {
  if (example) return sampleAutomations(path, options)
  const response = await fetch(base + path, { cache: 'no-store', ...options })
  if (!response.headers.get('content-type')?.includes('json'))
    throw Error('Check the local Span API and refresh.')
  const data = await response.json()
  if (!response.ok) throw Error(data.title || 'Could not update automations.')
  if (!options?.method && (!Array.isArray(data?.rules) || !Array.isArray(data?.available)))
    throw Error('Check the local Span API and refresh.')
  return { data: data as Listing, tag: response.headers.get('etag') || '' }
}
export function useAutomations(editing: boolean, enabled = true) {
  const [snapshot, set] = useState<Awaited<ReturnType<typeof request>>>()
  const [error, fail] = useState('')
  const [readError, report] = useState('')
  const [pending, wait] = useState(false)
  const seq = useRef(0)
  const reload = useCallback(async () => {
    const id = ++seq.current
    try {
      const result = await request()
      if (id === seq.current) {
        set(result)
        report('')
      }
    } catch (e) {
      if (id === seq.current) report((e as Error).message)
    }
  }, [])
  const data = snapshot?.data
  const busy = !!data?.stage || !!data?.active
  useEffect(() => {
    if (!enabled || (editing && !busy) || pending) return
    void reload()
    const timer = window.setInterval(
      () => {
        if (!document.hidden) void reload()
      },
      busy ? 1400 : 20000,
    )
    window.addEventListener('focus', reload)
    return () => {
      seq.current++
      clearInterval(timer)
      window.removeEventListener('focus', reload)
    }
  }, [busy, pending, reload, editing, enabled])
  async function change(
    method: 'POST' | 'DELETE' | 'PUT',
    path: string,
    config?: Config | AgentProfile | ProfileUpdate,
    expectedVersion?: number,
  ) {
    if (expectedVersion !== undefined && snapshot?.data.version !== expectedVersion) {
      fail('Agent data changed. Close and reopen the editor before saving.')
      return false
    }
    if (!snapshot?.tag || pending || busy) {
      fail('Could not save while syncing. Refresh and try again.')
      return false
    }
    wait(true)
    fail('')
    try {
      await request(path, {
        method,
        headers: {
          'If-Match': snapshot.tag,
          'X-Sync-Version': String(snapshot.data.version),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(config),
      })
      return true
    } catch (e) {
      fail((e as Error).message)
      return false
    } finally {
      await reload()
      wait(false)
    }
  }
  return {
    data,
    pending,
    busy,
    error: error || readError,
    change,
    reset: () => fail(''),
    refresh: () => {
      fail('')
      void reload()
    },
  }
}
