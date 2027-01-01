export type CodeSymbol = {
  id: number
  name: string
  kind: string
  line: number
  column: number
  calls: number[]
  fields?: { name: string; owner: number; line: number; reference?: string; optional: boolean }[]
  test: boolean
}

export type SourceFile = {
  fingerprint?: string
  path: string
  symbols: CodeSymbol[]
  imports: string[]
  owners: string[]
  partial: boolean
  unresolved: number
}
export type CodeGraph = {
  headings?: string[]
  commit: string
  files: SourceFile[]
  skipped: number
  partialOwners: boolean
}

// The first visit is the shortest dependency chain. Exclude the selected node even in cycles.
export function changeImpact(incoming: Map<string, string[]>, start: string) {
  const queue = [{ path: start, distance: 0, via: '' }]
  const seen = new Set([start])
  for (const { path, distance } of queue) {
    for (const importer of incoming.get(path) ?? []) {
      if (seen.has(importer)) continue
      seen.add(importer)
      queue.push({ path: importer, distance: distance + 1, via: path })
    }
  }
  return queue.slice(1)
}

export function codeLink(repo: string, path?: string) {
  const query = new URLSearchParams({ repo })
  if (path) query.set('file', path)
  return '#/code-intelligence?' + query.toString()
}
