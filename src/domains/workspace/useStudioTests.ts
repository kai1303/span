import { useEffect, useRef, useState } from 'react'
import { answerText } from '../../shell/agentClient'
import { endpoint, example } from './repository'
import { recentRuns, type TestJob, type TestRun } from './studioRequests'

export function useStudioTests(initial: TestRun[], persist?: (history: TestRun[]) => Promise<boolean>) {
  const [history, update] = useState(initial)
  const [current, show] = useState<TestRun>()
  const [stream, write] = useState('')
  const [progress, setProgress] = useState('')
  const [testing, setTesting] = useState(false)
  const active = useRef<AbortController | null>(null)
  const sequence = useRef(initial[0]?.number ?? 0)
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )

  const [unsaved, markUnsaved] = useState(false)
  async function execute(job: TestJob, signal: AbortSignal): Promise<TestRun> {
    const at = Date.now()
    const started = performance.now()
    let output = ''
    let error = ''
    function replace(text: string) {
      output = text
      if (!job.scenario) write(text)
    }
    try {
      const response = await fetch(endpoint + '/answers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify(job.request),
      })
      for await (const text of answerText(response, { onReplace: replace })) replace(output + text)
    } catch (e) {
      if (!signal.aborted) error = (e as Error).message || 'Test failed.'
    }
    return {
      ...job,
      at,
      elapsed: Math.round(performance.now() - started),
      number: ++sequence.current,
      output,
      error,
      status: signal.aborted ? 'Stopped' : error ? 'Failed' : 'Completed',
    }
  }

  async function runJobs(jobs: TestJob[]) {
    if (active.current || example || !jobs.length) return
    const controller = new AbortController()
    active.current = controller
    setTesting(true)
    show(undefined)
    write('')
    let next = history
    try {
      for (const [index, job] of jobs.entries()) {
        if (controller.signal.aborted) break
        if (job.scenario) setProgress(`Running ${index + 1} of ${jobs.length} · ${job.scenario.name}`)
        const record = await execute(job, controller.signal)
        if (active.current !== controller) return
        next = recentRuns(record, next)
        update(next)
        if (!job.scenario) show(record)
      }
      // Save the batch together so every result uses the same profile revision.
      if (persist) markUnsaved(!(await persist(next)))
    } finally {
      active.current = null
      setProgress('')
      write('')
      setTesting(false)
    }
  }
  return {
    history,
    unsaved,
    current,
    stream,
    testing,
    progress,
    runJobs,
    reset: () => show(undefined),
    stop: () => active.current?.abort(),
    clear: async () => {
      if (persist && !(await persist([]))) return
      markUnsaved(false)
      update([])
      show(undefined)
    },
  }
}
