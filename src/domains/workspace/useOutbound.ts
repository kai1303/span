import { useState, useEffect } from 'react'
import { endpoint, example } from './repository'
import { active, type Queue, type requestFor } from './publishing'

const change = 'workspace-outbound'
const url = (id: string) => endpoint + '/outbound' + (id ? '/' + encodeURIComponent(id) : '')
async function request(id: string, init?: RequestInit) {
  const response = await fetch(url(id), { cache: 'no-store', ...init })
  if (!response.headers.get('content-type')?.includes('json')) throw Error('Span API unavailable.')
  const data = await response.json()
  if (!response.ok) throw Error(data.title || 'Could not load publishing details.')
  return { data, tag: response.headers.get('etag') ?? '' }
}
export function useOutbound<T extends Pick<Queue, 'jobs' | 'version'>>(id = '') {
  const [result, set] = useState<{ data: T; tag: string }>()
  const [error, fail] = useState('')
  const [generation, reload] = useState(0)
  useEffect(() => {
    if (example) return
    let live = true
    let timer: number | undefined
    const controller = new AbortController()
    const refresh = () => reload((i) => i + 1)
    async function load() {
      let delay = id ? 0 : 15000
      try {
        const response = await request(id, { signal: controller.signal })
        if (!live) return
        set(response)
        fail('')
        if (response.data.jobs.some(active)) delay = 900
      } catch (e) {
        if (live) fail((e as Error).message)
      }
      if (live && delay) timer = window.setTimeout(load, delay)
    }
    void load()
    window.addEventListener(change, refresh)
    return () => {
      live = false
      controller.abort()
      window.clearTimeout(timer)
      window.removeEventListener(change, refresh)
    }
  }, [id, generation])
  return { ...result, error, refresh: () => reload((i) => i + 1) }
}
export async function publish(id: string, tag: string, body: NonNullable<ReturnType<typeof requestFor>>) {
  const tab = ['googlecalendar', 'googlemeet', 'googledrive', 'gmail'].includes(body.provider)
    ? window.open('about:blank', '_blank')
    : null
  if (tab) tab.opener = null
  try {
    const { data } = await request(id, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': tag },
      body: JSON.stringify(body),
    })
    if (data.url?.startsWith('https://accounts.google.com/')) {
      tab?.location.replace(data.url)
      return { id: data.id as string, url: data.url as string }
    }
    tab?.close()
    return { id: data.id as string, url: '' }
  } catch (e) {
    tab?.close()
    throw e
  } finally {
    window.dispatchEvent(new Event(change))
  }
}
