import type { AgentTool } from './response.ts'

const labels = {
  connector: ['made', 'connector call', 'connector calls'],
  shell: ['ran', 'command', 'commands'],
  edit: ['edited', 'file', 'files'],
  preview: ['previewed', 'edit', 'edits'],
  read: ['read', 'file', 'files'],
  search: ['ran', 'search', 'searches'],
  other: ['ran', 'tool', 'tools'],
} as const

function argumentsOf(tool: AgentTool): Record<string, unknown> {
  try {
    const parsed = JSON.parse(tool.arguments)
    if (parsed && typeof parsed === 'object') return parsed
  } catch {
    // Inputs may still be streaming.
  }
  return {}
}

export function toolSummary(tool: AgentTool, streaming: boolean) {
  const { name, status, outcome } = tool
  const running = streaming && (status === 'calling' || status === 'running')
  const failure =
    outcome === 'failed' || outcome === 'declined'
      ? outcome
      : outcome === 'stopped' || (!running && status !== 'completed')
        ? 'stopped'
        : undefined
  const args = argumentsOf(tool)
  const paths: string[] = []
  if (Array.isArray(args.changes)) {
    for (const row of args.changes) if (typeof row?.path === 'string') paths.push(row.path)
  }
  const path = args.path ?? args.file_path
  if (!paths.length && typeof path === 'string') paths.push(path)
  const target = paths.length > 1 ? paths.length + ' files' : paths[0] || 'file'
  const action = (past: string, active: string) => (running ? active : past)
  let kind: keyof typeof labels = 'other'
  let text = name
  let command = ''
  let shell: { verb: string; title: string; cwd?: string } | undefined
  // The local Span label is not a provider hostname. Space renders these as ordinary tools.
  if ((tool.mcp_logo_host && tool.mcp_logo_host !== 'Span') || name.startsWith('mcp__')) {
    kind = 'connector'
  } else if (['shell', 'Bash', 'execute', 'execute_bash', 'execute_pwsh'].includes(name)) {
    kind = 'shell'
    command = typeof args.command === 'string' ? args.command : ''
    const short = command
      .replace(/^(?:\/[^ ]*\/)?(?:ba|z|da|k)?sh\s+-(?:lc|cl|c)\s+/, '')
      .replace(/^(['"])(.*)\1$/, '$2')
    const verb = failure ? failure[0].toUpperCase() + failure.slice(1) : action('Ran', 'Running')
    shell = { verb, title: short || 'command', cwd: typeof args.cwd === 'string' ? args.cwd : undefined }
    text = verb + ' ' + shell.title
  } else if (['write_file', 'edit_file', 'fs_write', 'fs_append', 'Write', 'fileChange'].includes(name)) {
    kind = args.dryRun ? 'preview' : 'edit'
    text = (args.dryRun ? action('Previewed ', 'Previewing ') : action('Edited ', 'Editing ')) + target
  } else if (['read_file', 'Read', 'read', 'read_text_file'].includes(name)) {
    kind = 'read'
    text = action('Read ', 'Reading ') + target
  } else if (['search', 'search_files', 'file_search', 'Grep', 'Glob'].includes(name)) {
    kind = 'search'
    text =
      action('Searched ', 'Searching ') +
      (typeof args.query === 'string' ? 'for “' + args.query + '”' : 'files')
  }
  if (failure && kind !== 'shell') text += ' · ' + failure[0].toUpperCase() + failure.slice(1)
  else if (kind === 'other' || kind === 'connector')
    text += running ? (status === 'calling' ? ' · Preparing' : ' · Running') : ' · Completed'
  return { text, kind, running, failure, command, paths, shell }
}

export function groupSummary(rows: ReturnType<typeof toolSummary>[]) {
  const counts = new Map<keyof typeof labels, { count: number; paths: Set<string> }>()
  const failures = new Map<string, number>()
  for (const { kind, failure, paths } of rows) {
    if (failure) {
      failures.set(failure, (failures.get(failure) ?? 0) + 1)
      continue
    }
    const group = counts.get(kind) ?? { count: 0, paths: new Set<string>() }
    if ((kind === 'read' || kind === 'edit') && paths.length) for (const path of paths) group.paths.add(path)
    else group.count++
    counts.set(kind, group)
  }
  const actions = [...counts]
    .map(([kind, { count, paths }]) => {
      const [verb, one, many] = labels[kind]
      const total = count + paths.size
      return verb + ' ' + total + ' ' + (total === 1 ? one : many)
    })
    .join(', ')
  const result = [actions, ...[...failures].map(([status, n]) => n + ' ' + status)]
    .filter(Boolean)
    .join(' · ')
  return result.charAt(0).toUpperCase() + result.slice(1)
}
