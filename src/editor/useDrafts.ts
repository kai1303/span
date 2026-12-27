import { useEffect, useReducer, useState } from 'react'
import { Drafts } from './drafts'
import type { RecordItem } from '../workspace'

export function useDrafts(
  id: string | undefined,
  write: (item: RecordItem, remove: boolean, patch: Partial<RecordItem>) => Promise<void>,
) {
  const [, refresh] = useReducer((x) => x + 1, 0)
  const [drafts] = useState(() => new Drafts((item, patch) => write(item, false, patch), refresh))
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (drafts.pending) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [drafts])
  useEffect(
    () => () => {
      if (id) void drafts.flush(id)
    },
    [drafts, id],
  )
  return drafts
}
