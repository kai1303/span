import { useEffect, useMemo, useState } from 'react'
import type { Workspace } from '../../../workspace'
import { briefingInputs, type BriefingInputs } from './briefingInputs'
import { endpoint } from '../repository'
import { dailyBriefing } from './briefingSignals'
import { learnPreferences } from '../learning'
import { checkActions, outcomes, type Checks } from '../actionOutcomes'

export type BriefingModel = ReturnType<typeof useBriefing>
export function useBriefing(
  workspace: Workspace | undefined,
  today: string,
  reading: 'home' | 'inbox' | undefined,
  now: number,
) {
  const items = workspace?.items,
    history = workspace?.actions
  const [snapshot, set] = useState<BriefingInputs>()
  const [checks, update] = useState<Checks>()
  const [revision, retry] = useState(0)
  useEffect(() => {
    if (!items) return
    const rows = items
    let controller: AbortController | undefined
    async function refresh() {
      if (document.hidden) return
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      const result = await briefingInputs(endpoint, signal)
      if (signal.aborted) return
      set(result)
      try {
        const next = await checkActions(endpoint, rows, history ?? [], today, result, signal)
        if (!signal.aborted)
          update((previous) =>
            next.unavailable
              ? { ...next, claims: previous?.claims.map((a) => ({ ...a, label: null })) ?? [] }
              : next,
          )
      } catch {
        if (!signal.aborted)
          update(
            (previous) =>
              previous && {
                ...previous,
                claims: previous.claims.map((a) => ({ ...a, label: null })),
                matches: new Map(),
                unavailable: true,
                timelineMissing: true,
                sources: undefined,
                syncVersion: undefined,
              },
          )
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 15 * 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller?.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [items, history, today, revision, reading])
  const groups = useMemo(
    () =>
      dailyBriefing(
        items ?? [],
        today,
        snapshot?.claims ?? [],
        snapshot?.changes ?? [],
        snapshot?.calibration,
      ),
    [items, today, snapshot],
  )
  const actions = useMemo(
    () => outcomes(items ?? [], history ?? [], today, now, checks),
    [items, history, today, now, checks],
  )
  const preferences = useMemo(() => learnPreferences(actions, checks), [actions, checks])
  const followups = new Set(actions.filter((a) => a.state === 'Follow up').map((a) => a.receipt.key)).size
  return {
    groups,
    preferences,
    calibration: snapshot?.calibration,
    claims: snapshot?.claims,
    missing: snapshot?.missing,
    refresh: () => retry((n) => n + 1),
    actions,
    followups,
    checks,
  }
}
