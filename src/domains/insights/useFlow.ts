import { useEffect, useMemo, useState } from 'react'
import { endpoint } from '../workspace/repository'
import { useFlowSource } from './useFlowSource'
import { flowData } from './flowData'
import { flowMoves } from './flowMoves'
import type { InsightProps } from './Summary'
import type { Transitions } from './flowTypes'

export function useFlow(view: InsightProps, project: string, owner: string) {
  const [history, set] = useState<Transitions>()
  const [failed, fail] = useState(false)
  const [retry, refresh] = useState(0)
  const { items, from, to, days, custom } = view
  const now = view.now.getTime()
  useEffect(() => {
    const controller = new AbortController()
    fail(false)
    fetch(endpoint + '/task-transitions', { cache: 'no-store', signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error()
        const result = await r.json()
        if (!controller.signal.aborted) set(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          set(undefined)
          fail(true)
        }
      })
    return () => controller.abort()
  }, [items, retry])
  const { feed, enabled, stale, input } = useFlowSource(items, now, history)
  const result = useMemo(
    () => flowData(items, input.history, input.pulls, { from, to, days, custom }, now, project, owner),
    [items, input, now, from, to, days, custom, project, owner],
  )
  return {
    feed,
    pulls: input.pulls,
    enabled,
    stale,
    failed,
    loading: !history && !failed,
    retry: () => refresh((n) => n + 1),
    result,
    moves: flowMoves(result, !stale),
    filtered: !!(project || owner),
  }
}
