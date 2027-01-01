import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Anchor, EmptyState, LoadingIndicator, Notice, Select, Tooltip } from '../../../design-system'
import type { ExtensionProps } from '../../../shell/extensions'
import { example } from '../repository'
import { checkoutNodeId, type RepositoryNode } from '../knowledgeMap'
import { codeIndex, repositories } from './client'
import { codeLink, type CodeGraph } from './graph'
import { Intelligence } from './Intelligence'
import './code.css'

export default function CodeIntelligence({ query, items }: ExtensionProps) {
  const params = new URLSearchParams(query)
  const requested = params.get('repo')
  const [attempt, refresh] = useState(0)
  const [repos, set] = useState<RepositoryNode[]>()
  const [error, report] = useState('')
  useEffect(() => {
    const request = new AbortController()
    repositories(request.signal)
      .then((data) => {
        if (!request.signal.aborted) set(data)
      })
      .catch(() => {
        if (!request.signal.aborted) report('Could not load repositories. Check the local API and refresh.')
      })
    return () => request.abort()
  }, [attempt])
  const repo =
    requested !== null ? repos?.find((r) => r.id === requested) : repos?.length === 1 ? repos[0] : undefined
  const latest = repo?.sessions.slice().sort((a, b) => (b.created ?? 0) - (a.created ?? 0))[0]
  const task = latest && items.find((item) => item.id === latest.task)
  return (
    <div className="code-page">
      <div className="line code-tools">
        {!!repos?.length && (
          <Select
            label="Repository"
            value={repo?.id ?? ''}
            triggerLabel={repo?.github || repo?.name || 'Select repository'}
            options={repos.map((r) => ({
              value: r.id,
              label: (r.github || r.name) + ' · ' + r.id.slice(0, 6),
            }))}
            onChange={(id) => {
              location.hash = codeLink(id)
            }}
          />
        )}
        {example ? (
          <small>Example repository</small>
        ) : (
          <>
            <Tooltip
              hint="Refresh repositories and HEAD"
              aria-label="Refresh code index"
              variant="quiet"
              onClick={() => {
                set(undefined)
                report('')
                refresh((n) => n + 1)
              }}
            >
              <RefreshCw />
            </Tooltip>
            <Anchor className="quiet" href="#/integrations?view=repositories">
              Manage repositories
            </Anchor>
            {repo && (
              <Anchor className="quiet" href={'#/knowledge?node=' + encodeURIComponent(checkoutNodeId(repo))}>
                View in Knowledge
              </Anchor>
            )}
          </>
        )}
        <Anchor className="quiet end" href="#/factory">
          Software factory
        </Anchor>
      </div>
      {error ? (
        <Notice role="alert">{error}</Notice>
      ) : !repos ? (
        <LoadingIndicator block label="Loading repositories" />
      ) : !repo ? (
        <EmptyState>
          {requested !== null
            ? 'This checkout is no longer registered. Choose another repository.'
            : repos.length
              ? 'Select a repository above to explore its latest commit.'
              : 'Add a trusted Git checkout in Manage repositories to explore its latest commit.'}
        </EmptyState>
      ) : (
        <Repository key={repo.id} repo={repo} query={query} />
      )}
      {latest && task && (
        <Anchor className="quiet code-session" href={'#/factory?run=' + encodeURIComponent(latest.id)}>
          Latest Factory session · {task.title} · {latest.stage}
        </Anchor>
      )}
    </div>
  )
}

function Repository({ repo, query }: { repo: RepositoryNode; query?: string }) {
  const [graph, set] = useState<CodeGraph>()
  const [error, report] = useState('')
  useEffect(() => {
    const request = new AbortController()
    codeIndex(repo.id, request.signal)
      .then((data) => {
        if (!request.signal.aborted) set(data)
      })
      .catch((e) => {
        if (!request.signal.aborted) report(e.message)
      })
    return () => request.abort()
  }, [repo.id])
  if (error) return <Notice role="alert">{error}</Notice>
  if (!graph) return <LoadingIndicator block label="Indexing committed files" />
  return <Intelligence repo={repo.id} initial={graph} query={query} />
}
