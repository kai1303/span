import { useCallback, useEffect, useState } from 'react'

function prepend(list: string[], value: string, limit: number) {
  return [value, ...list.filter((v) => v !== value)].slice(0, limit)
}

// Keep only IDs and accepted queries, for the lifetime of this workspace.
export function useSearchHistory(opened?: string) {
  const [ids, setIds] = useState<string[]>([])
  const [queries, setQueries] = useState<string[]>([])
  useEffect(() => {
    if (opened) setIds((current) => prepend(current, opened, 20))
  }, [opened])
  const remember = useCallback((query: string) => {
    if (query.trim()) setQueries((current) => prepend(current, query.trim(), 5))
  }, [])
  return { ids, queries, remember, clear: () => setQueries([]) }
}
