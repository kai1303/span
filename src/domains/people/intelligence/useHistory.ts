import { useMemo } from 'react'
import { example } from '../../workspace/repository'
import { syncDate, useGitHubResource } from '../../workspace/githubClient'
import { sampleHistory } from './sample'
import { history } from './contributions'

export function useHistory(today: string) {
  const { data, offline } = useGitHubResource('/pull-requests')
  const enabled = example || !!data?.selection?.people
  const rows = useMemo(
    () => history(example ? sampleHistory(today) : data?.selection?.people ? data.samples : []),
    [today, data],
  )
  const status = example
    ? 'Example GitHub history'
    : !data && !offline
      ? 'Loading GitHub…'
      : offline && !data
        ? 'GitHub sync unavailable'
        : !enabled
          ? 'Enable contribution history in Integrations → GitHub.'
          : [
              offline || data?.error ? 'Last sync unavailable' : data?.paused ? 'Sync paused' : 'GitHub',
              data?.synced ? syncDate(data.synced) : 'No sync yet',
            ].join(' · ')
  return { ...rows, enabled, status }
}
