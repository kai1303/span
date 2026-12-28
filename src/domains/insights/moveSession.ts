import { createContext, useRef, useState } from 'react'
import type { Move } from './moveRules'

export const moveKey = (move: Move) =>
  JSON.stringify([
    move.id,
    move.reason,
    move.journeys?.map((j) => j.id).sort(),
    move.rows.map((r) => r.id).sort(),
  ])

// Session-only, shared between Home and Insights. Changed evidence brings a move back.
export function useMoveSession() {
  const agentDraft = useRef<((prompt: string,attached?:boolean) => boolean) | null>(null)
  const [dismissed, setDismissed] = useState<string[]>([])
  return {
    agentDraft,
    dismissed,
    dismiss: (move: Move) => setDismissed((keys) => [...keys, moveKey(move)]),
    restore: (keys: string[]) => setDismissed((list) => list.filter((k) => !keys.includes(k))),
  }
}
export const MoveSession = createContext<ReturnType<typeof useMoveSession> | null>(null)
