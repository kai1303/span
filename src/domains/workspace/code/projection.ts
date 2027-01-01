import { changeImpact, type CodeGraph, type CodeSymbol, type SourceFile } from './graph.ts'
import { moduleNames, modulePath } from './modules.ts'
import type { MapLink } from '../../../design-system/radialLayout'

export const levels = ['Modules', 'Files', 'Symbols'] as const
export const graphLevels = ['Modules', 'Symbols'] as const
export type Level = (typeof levels)[number]
export type Entry = {
  id: string
  level: Level
  name: string
  folder: string
  file?: SourceFile
  symbol?: CodeSymbol
  children: string[]
  targets: string[]
}
export type Selection = { level: Level; id?: string; scope?: string }
const nodeLimit = 60
const colors = ['#af9bfc', '#72c1eb', '#65cdb2', '#f2b474', '#e58bb6', '#8d9af9', '#d49d79', '#71c8d8']
const basename = (name: string) => name.split('/').at(-1)!
const symbolId = (path: string, s: CodeSymbol) => JSON.stringify([path, s.line, s.column, s.name])
const moduleId = (path: string) => 'module:' + path
const fileId = (path: string) => 'file:' + path

export function codeModel(graph: CodeGraph) {
  const entries = new Map<string, Entry>()
  const incoming = new Map<string, string[]>()
  const groups = new Map<string, string>()
  const members = new Map<string, Entry[]>()
  const byNumber = new Map<number, string>()
  const layers: Record<Level, Entry[]> = { Modules: [], Files: [], Symbols: [] }
  function add(entry: Entry) {
    entries.set(entry.id, entry)
    incoming.set(entry.id, [])
    layers[entry.level].push(entry)
    return entry
  }
  for (const file of graph.files) {
    const folder = modulePath(file.path)
    if (!groups.has(folder)) groups.set(folder, colors[groups.size % colors.length])
    const module =
      entries.get(moduleId(folder)) ??
      add({ id: moduleId(folder), name: folder, folder, level: 'Modules', children: [], targets: [] })
    const row = add({
      id: fileId(file.path),
      name: basename(file.path),
      file,
      folder,
      level: 'Files',
      children: [],
      targets: file.imports.map(fileId),
    })
    module.children.push(row.id)
    for (const symbol of file.symbols) {
      const id = symbolId(file.path, symbol)
      byNumber.set(symbol.id, id)
      add({ id, name: symbol.name, file, folder, symbol, level: 'Symbols', children: [], targets: [] })
      row.children.push(id)
    }
  }
  for (const entry of layers.Symbols) {
    entry.targets = entry.symbol!.calls.flatMap((n) => byNumber.get(n) ?? [])
  }
  for (const module of layers.Modules) {
    const files = module.children.map((id) => entries.get(id)!)
    const symbols = files.flatMap((file) => file.children.map((id) => entries.get(id)!))
    members.set(module.id, symbols)
    // A resolved cross-module call may have no corresponding file import, e.g. a Rust qualified call.
    const targets = [...files, ...symbols].flatMap((entry) =>
      entry.targets.map((key) => entries.get(key)?.folder),
    )
    module.targets = [
      ...new Set(targets.filter((v): v is string => !!v && v !== module.folder).map(moduleId)),
    ]
  }
  for (const entry of entries.values()) {
    for (const target of entry.targets) incoming.get(target)?.push(entry.id)
  }
  const names = moduleNames(groups.keys())
  for (const module of layers.Modules) module.name = names.get(module.folder)!
  const initial: Level = 'Modules'
  return { entries, incoming, layers, groups, members, names, initial }
}
export type Model = ReturnType<typeof codeModel>

export function selection(model: Model, params: URLSearchParams): Selection {
  const file = params.get('file')
  const level = levels.find((l) => l === params.get('level')) ?? (file ? 'Files' : model.initial)
  const id = params.get('node') ?? (file ? fileId(file) : undefined)
  return { level, id, scope: params.get('scope') ?? undefined }
}
export function destination(repo: string, { level, id, scope }: Selection) {
  const params = new URLSearchParams({ repo, level })
  if (id) params.set('node', id)
  if (scope) params.set('scope', scope)
  return '#/code-intelligence?' + params
}
export function matching(model: Model, { level, scope }: Selection, filter: string) {
  const query = filter.trim().toLowerCase()
  const rows = !scope
    ? model.layers[level]
    : ((level === 'Symbols' ? model.members.get(scope) : undefined) ??
      model.entries.get(scope)?.children.map((key) => model.entries.get(key)!) ??
      [])
  const matches = (row: Entry) =>
    [row.name, row.folder, row.file?.path, ...(row.file?.owners ?? [])]
      .join(' ')
      .toLowerCase()
      .includes(query)
  return rows.filter(
    (row) =>
      row.level === level &&
      (!query ||
        matches(row) ||
        (row.level === 'Modules' && row.children.some((id) => matches(model.entries.get(id)!)))),
  )
}
export function trace(model: Model, entry?: Entry) {
  const incoming = entry ? model.incoming.get(entry.id)! : []
  const outgoing = entry?.targets ?? []
  const affected = entry ? changeImpact(model.incoming, entry.id) : []
  return { incoming, outgoing, affected }
}

// Compute impact against the whole repository before limiting graph density.
// Include connected nodes outside a folder when inspecting a scoped selection.
export function project(
  model: Model,
  rows: Entry[],
  entry: Entry | undefined,
  connections: ReturnType<typeof trace>,
  impact: boolean,
) {
  const priorities = new Set<string>()
  if (entry) {
    priorities.add(entry.id)
    if (impact) for (const item of connections.affected) priorities.add(item.path)
    else {
      // Retain source call targets when callers alone could fill the graph.
      const { incoming, outgoing } = connections
      for (const id of entry.symbol ? [...outgoing, ...incoming] : [...incoming, ...outgoing])
        priorities.add(id)
    }
  }
  const included = new Set(rows.map((row) => row.id))
  const expanded = Array.from(priorities).filter((k) => !included.has(k))
  const total = rows.length + expanded.length
  // When the graph is dense, lead with the most connected entries. Keep the
  // selected node and its nearest dependencies ahead of that overview.
  const degree = (row: Entry) => row.targets.length + model.incoming.get(row.id)!.length
  const visible =
    total <= nodeLimit
      ? [...rows, ...expanded.map((k) => model.entries.get(k)!)]
      : [...priorities]
          .slice(0, nodeLimit)
          .map((k) => model.entries.get(k)!)
          .concat(
            priorities.size >= nodeLimit
              ? []
              : rows
                  .filter((row) => !priorities.has(row.id))
                  .sort((a, b) => degree(b) - degree(a))
                  .slice(0, nodeLimit - priorities.size),
          )
  const visibleIds = new Set(visible.map((row) => row.id))
  const labels = new Map<string, number>()
  const seen = new Map<string, number>()
  for (const r of visible) labels.set(r.name, (labels.get(r.name) ?? 0) + 1)
  const nodes = visible.map((r) => {
    const folder = r.folder
    const group = model.names.get(folder)!
    const base = labels.get(r.name)! > 1 ? r.name + ' · ' + group : r.name
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    const label = n > 1 ? base + ' ' + n : base
    const count = model.members.get(r.id)?.length
    const branch =
      count !== undefined
        ? count + (count === 1 ? ' symbol' : ' symbols')
        : label.length > 25
          ? label.slice(0, 12) + '…' + label.slice(-12)
          : label
    return {
      id: r.id,
      label,
      group,
      branch,
      shortGroup: group.slice(0, 12),
      color: model.groups.get(folder)!,
    }
  })
  const links: MapLink[] = []
  const marked = new Set<MapLink>()
  const paths = new Map(connections.affected.map((a) => [a.path, a.distance]))
  if (entry) paths.set(entry.id, 0)
  for (const r of visible) {
    for (const target of r.targets) {
      if (!visibleIds.has(target)) continue
      const link: MapLink = {
        from: r.id,
        to: target,
        labels: r.symbol
          ? ['Calls', 'Called by']
          : r.file
            ? ['Imports', 'Imported by']
            : ['Depends on', 'Used by'],
      }
      links.push(link)
      if (
        impact
          ? paths.has(target) && paths.get(r.id) === paths.get(target)! + 1
          : r.id === entry?.id || target === entry?.id
      )
        marked.add(link)
    }
  }
  return {
    nodes,
    links,
    total,
    emphasis: entry ? { ids: priorities, links: marked } : undefined,
  }
}
