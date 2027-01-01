import { endpoint, example } from '../repository'
import type { RepositoryNode } from '../knowledgeMap'
import type { CodeGraph } from './graph'
import { demoRepository, demoCode } from './sample'

const base = endpoint + '/integrations/repositories'
export async function repositories(signal: AbortSignal): Promise<RepositoryNode[]> {
  if (example) return [demoRepository]
  const response = await fetch(base + '/graph', { cache: 'no-store', signal })
  const data = await response.json()
  if (!response.ok || !Array.isArray(data?.repositories)) throw Error('Could not load repositories.')
  return data.repositories
}

export async function codeIndex(id: string, signal: AbortSignal): Promise<CodeGraph> {
  if (example) return demoCode
  if (!/^[a-f0-9]{24}$/.test(id)) throw Error('Choose a registered checkout.')
  for (let attempt = 0; attempt < 60; attempt++) {
    signal.throwIfAborted()
    const response = await fetch(base + '/' + id + '/code', { cache: 'no-store', signal })
    if (response.status === 202) {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      continue
    }
    const data = await response.json().catch(() => null)
    if (!response.ok || !Array.isArray(data?.files))
      throw Error(data?.title || 'Could not index this checkout. Check that the Span API is up to date.')
    if (
      data.files.some((file: CodeGraph['files'][number]) => file.symbols.some((s) => !Array.isArray(s.calls)))
    )
      throw Error('Restart the Span API to load symbol connections.')
    return data
  }
  throw Error('Indexing is taking longer than expected. Refresh to check again.')
}

export type CallSite = { start: number; end: number; target: number }
export type Definition = { firstLine: number; code: string; sites: CallSite[] }

// Only the local source pane calls this. Keep source out of the graph model,
// persistence, search and agent snapshots.
export async function definition(
  repo: string,
  commit: string,
  id: number,
  signal: AbortSignal,
): Promise<Definition> {
  if (
    example ||
    !/^[a-f0-9]{24}$/.test(repo) ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit) ||
    !Number.isSafeInteger(id) ||
    id < 0
  )
    throw Error('Select an indexed symbol.')
  for (let attempt = 0; attempt < 30; attempt++) {
    signal.throwIfAborted()
    const res = await fetch(base + '/' + repo + '/code/' + commit + '/symbols/' + id, {
      signal,
      cache: 'no-store',
    })
    if (res.status === 202) {
      await new Promise((resolve) => setTimeout(resolve, 750))
      continue
    }
    const data = await res.json().catch(() => null)
    if (
      !res.ok ||
      data?.commit !== commit ||
      data.symbol !== id ||
      !Number.isSafeInteger(data.firstLine) ||
      data.firstLine < 1 ||
      typeof data.code !== 'string' ||
      !data.code
    )
      throw Error(data?.title || 'Source unavailable. Refresh the repository and try again.')
    const sites = Array.isArray(data.sites)
      ? data.sites.filter(
          (site: CallSite) =>
            site &&
            Number.isSafeInteger(site.target) &&
            Number.isSafeInteger(site.start) &&
            Number.isSafeInteger(site.end) &&
            site.start >= 0 &&
            site.end > site.start &&
            site.end <= data.code.length &&
            site.end - site.start <= 128,
        )
      : []
    return { code: data.code, firstLine: data.firstLine, sites }
  }
  throw Error('Indexing is taking longer than expected. Try again shortly.')
}
