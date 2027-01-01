import { useEffect, useState } from 'react'
import { workspaceActivity } from './repository'
import type { RecordChange } from './actionLog'

type Batch = { revision: number; entries: RecordChange[]; more: boolean }

export function useActionLog(revision: number | undefined, reload: (() => Promise<void>) | undefined) {
  const [batch, setBatch] = useState<Batch>()
  const [cursor, setCursor] = useState<{ revision: number; offset: number }>()
  const [searchAll, setSearchAll] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const current = batch?.revision === revision ? batch : undefined
  useEffect(() => {
    if (revision === undefined) return
    let active = true
    const offset = cursor?.revision === revision ? cursor.offset : 0
    setLoading(true)
    setError('')
    void workspaceActivity(offset).then(
      async ({ entries, more, tag }) => {
        if (!active) return
        if (tag !== '"' + revision + '"') {
          await reload?.()
          if (!active) return
          setLoading(false)
          setError('Could not load the latest actions.')
          return
        }
        setLoading(false)
        setBatch((previous) => ({
          revision,
          more: more && entries.length > 0,
          entries: offset && previous?.revision === revision ? [...previous.entries, ...entries] : entries,
        }))
      },
      () => {
        if (!active) return
        setLoading(false)
        setError('Could not load record changes.')
      },
    )
    return () => {
      active = false
    }
  }, [revision, cursor, reload])

  // Browsing stays paged. Filters, sorting and breakdowns need the complete log.
  const scanning = searchAll && !!current?.more && !error
  useEffect(() => {
    if (scanning && current && !loading) {
      setCursor({ revision: current.revision, offset: current.entries.length })
    }
  }, [scanning, current, loading])

  return {
    searchAll: () => setSearchAll(true),
    entries: current?.entries ?? [],
    more: current?.more,
    loading: loading || scanning,
    error,
    loadMore: () => current && setCursor({ revision: current.revision, offset: current.entries.length }),
  }
}
