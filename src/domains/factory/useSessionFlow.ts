import { useEffect, useMemo, useRef, useState } from 'react'
import { useControlMotion } from '../../design-system'
import { endpoint, example } from '../workspace/repository'
import { handoffs, replayDuration, sampleSessions, sampleSlot } from './example'
import {
  runStatus,
  planningTests,
  sessionTrace,
  stageIndex,
  stages,
  ticketLabel,
  shortName,
  visitActivity,
  type Run,
} from './model'

const key = 'span.factory.read.v1:' + endpoint
function readVisits() {
  if (!example) {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (Array.isArray(ids)) return new Set<string>(ids.filter((id) => typeof id === 'string'))
    } catch {
      /* Private browsing can disable storage. */
    }
  }
  return new Set<string>()
}

const noRuns: Run[] = []

export function useSessionFlow(runs: Run[] = noRuns, enabled = true) {
  const { reduced } = useControlMotion()
  const [mounted, setMounted] = useState(false)
  const [paused, pause] = useState(false)
  const stopped = example && (!enabled || paused || reduced)
  const [fromList, highlightList] = useState<string>()
  const [fromMap, highlightMap] = useState<string>()
  const [step, setStep] = useState(0)
  const remaining = useRef<number | undefined>(undefined)
  const [read, mark] = useState(readVisits)
  const elapsed = step ? handoffs[step - 1].at : 0
  useEffect(() => {
    if (!example || !mounted || stopped) return
    const delay = remaining.current ?? (handoffs[step]?.at ?? replayDuration) - elapsed
    const due = performance.now() + delay
    let fired = false
    const timer = window.setTimeout(() => {
      fired = true
      remaining.current = undefined
      if (step === handoffs.length) {
        mark(new Set())
        setStep(0)
      } else setStep(step + 1)
    }, delay)
    return () => {
      window.clearTimeout(timer)
      if (!fired) remaining.current = Math.max(0, due - performance.now())
    }
  }, [step, elapsed, stopped, mounted])
  const trace = useMemo(() => {
    if (!enabled) return sessionTrace([])
    const sessions = example ? sampleSessions(runs, elapsed) : runs
    return sessionTrace(sessions)
  }, [enabled, runs, elapsed])
  const initial = useMemo(
    () => new Set(enabled && example ? sessionTrace(sampleSessions(runs)).visits.map((v) => v.id) : []),
    [runs, enabled],
  )
  const nodes = useMemo(() => {
    return trace.visits.map((visit) => {
      const { id, run, stage, index, slot, current, attempt, caption, status } = visit
      const unread = !initial.has(id) && !read.has(id)
      // Keep a stable ordering as the visible portion of each stage expands.
      return {
        id,
        track: run.id,
        visitOrder: example ? sampleSlot(slot, index) : slot * 4 + attempt,
        group: stage.name,
        branch: 'Visits',
        unread,
        activity: visitActivity(visit),
        color: stage.color,
        sectorColor: stage.color,
        label:
          run.title +
          ' · ' +
          stage.name +
          (caption ? ' · ' + caption : '') +
          (unread ? ' · Unread' : '') +
          (current && status !== stage.name ? ' · ' + status : ''),
      }
    })
  }, [trace, read, initial])
  function open(id: string) {
    const next = new Set(read).add(id)
    if (!example) {
      const run = trace.visits.find((v) => v.id === id)?.run
      for (const visit of trace.visits) if (visit.run === run) next.add(visit.id)
    }
    mark(next)
    if (!example) {
      try {
        localStorage.setItem(key, JSON.stringify([...next]))
      } catch {
        /* Keep the current view usable without browser storage. */
      }
    }
  }
  return {
    nodes,
    links: trace.links,
    visits: trace.visits,
    open,
    paused,
    setMounted,
    stopped,
    pause,
    fromList,
    highlightList,
    fromMap,
    highlightMap,
  }
}

// Graph filters must never hide a conversation from the dock.
export function filterFlow(
  flow: ReturnType<typeof useSessionFlow>,
  search: string,
  stage: string,
  since: number,
) {
  const term = search.trim().toLowerCase()
  if (!stage && !term && !since) return flow
  const matches = new Set<string>()
  for (const { run, order } of flow.visits) {
    if (order || run.created < since) continue
    const current = stages[stageIndex(run)]?.name
    const testing = planningTests(run) ? 'Testing' : ''
    if (stage && current !== stage && testing !== stage) continue
    if (
      !term ||
      [
        run.title,
        run.id,
        run.task,
        ticketLabel(run.task),
        shortName(run.path),
        current,
        testing,
        runStatus(run),
      ].some((value) => value?.toLowerCase().includes(term))
    )
      matches.add(run.id)
  }
  const visits = flow.visits.filter((v) => matches.has(v.run.id))
  const ids = new Set(visits.map((v) => v.id))
  return {
    ...flow,
    visits,
    nodes: flow.nodes.filter((n) => ids.has(n.id)),
    links: flow.links.filter((l) => ids.has(l.from) && ids.has(l.to)),
  }
}
