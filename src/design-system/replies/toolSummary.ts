import type { AgentTool } from './response.ts'
import { toolAction, toolOutcome } from './toolAction.ts'
import { toolProvider } from './toolProviders.ts'

const labels = {
  connector: ['made', 'making', 'connector call', 'connector calls'],
  shell: ['ran', 'running', 'command', 'commands'],
  edit: ['edited', 'editing', 'file', 'files'],
  preview: ['previewed', 'previewing', 'edit', 'edits'],
  read: ['read', 'reading', 'file', 'files'],
  search: ['ran', 'running', 'search', 'searches'],
  list: ['listed', 'listing', 'directory', 'directories'],
  web: ['ran', 'running', 'web action', 'web actions'],
  other: ['ran', 'running', 'tool', 'tools'],
} as const

// A tool can share an icon without sharing its output renderer (e.g. a recorded Node check).
function iconFor(name: string, kind: keyof typeof labels): keyof typeof labels | 'database' {
  if ((kind === 'connector' || kind === 'other') && /(?:^|__|\.)read(?:_?data)?$/i.test(name))
    return 'database'
  if (kind !== 'other') return kind
  if (['list_directory', 'list_files', 'LS', 'list'].includes(name)) return 'list'
  if (
    name.startsWith('browser_') ||
    ['web_search', 'web_fetch', 'WebSearch', 'WebFetch', 'webSearch', 'run_playwright'].includes(name)
  )
    return 'web'
  if (['node_test', 'npm_test'].includes(name)) return 'shell'
  if (['read_multiple_files', 'get_file_info', 'fs_read', 'view_image', 'Read file'].includes(name))
    return 'read'
  if (
    [
      'create_directory',
      'apply_patch',
      'Edit',
      'MultiEdit',
      'edit',
      'str_replace',
      'Edit file',
      'Write file',
      'NotebookEdit',
    ].includes(name)
  )
    return 'edit'
  if (name === 'grep_search') return 'search'
  return 'other'
}

function argumentsOf(tool: AgentTool): Record<string, unknown> {
  try {
    const parsed = JSON.parse(tool.arguments)
    if (parsed && typeof parsed === 'object') return parsed
  } catch {
    // Inputs may still be streaming.
  }
  return {}
}

function readExcerpts(tool: AgentTool, args: Record<string, unknown>) {
  if (tool.name !== 'read_file' || !Array.isArray(args.also) || !args.also.length || args.also.length > 4)
    return
  const requests = [args, ...args.also]
  if (!requests.every((r) => typeof r?.path === 'string')) return
  let states: string[] = []
  try {
    const result = JSON.parse(tool.result || '{}')
    if (
      Array.isArray(result?.excerpts) &&
      result.excerpts.length === requests.length &&
      result.excerpts.every((v: unknown) => typeof v === 'string' && ['Read', 'Reused', 'Unavailable', 'Deferred'].includes(v))
    )
      states = result.excerpts
  } catch {
    // An interrupted read may have only the request.
  }
  return requests.map(({ path, startLine, endLine }, index) => ({
    path: String(path),
    range: Number.isInteger(endLine)
      ? `L${Number.isInteger(startLine) ? startLine : 1}–${endLine}`
      : Number.isInteger(startLine)
        ? `from L${startLine}`
        : '',
    state: states[index],
  }))
}

export function runningTool({ status, outcome }: AgentTool) {
  return (
    (status === 'calling' || status === 'running') &&
    !['failed', 'declined', 'stopped', 'success'].includes(outcome ?? '')
  )
}

export function currentTool(tools: AgentTool[]) {
  for (let i = tools.length - 1; i >= 0; i--) {
    if (runningTool(tools[i])) return tools[i]
  }
}

export function toolSummary(tool: AgentTool, streaming: boolean) {
  const { name, status, outcome } = tool
  const running = streaming && runningTool(tool)
  const failure =
    outcome === 'failed' || outcome === 'declined'
      ? outcome
      : outcome === 'stopped' || (!running && status !== 'completed' && outcome !== 'success')
        ? 'stopped'
        : undefined
  const unavailable = (name === 'read_file' || name === 'list_files') && outcome === 'optional_unavailable'
  const args = argumentsOf(tool)
  const paths: string[] = []
  if (Array.isArray(args.changes)) {
    for (const row of args.changes) if (typeof row?.path === 'string') paths.push(row.path)
  }
  const path = args.path ?? args.file_path ?? args.filePath ?? args.target_file
  if (!paths.length && typeof path === 'string') paths.push(path)
  const excerpts = readExcerpts(tool, args)
  const returned = excerpts?.filter((r) => r.state !== 'Unavailable' && r.state !== 'Deferred')
  if (returned) paths.splice(0, paths.length, ...new Set(returned.map((r) => r.path)))
  const target = paths.length > 1 ? paths.length + ' files' : paths[0] || 'file'
  const action = (past: string, active: string) => (running || failure ? active : past)
  let kind: keyof typeof labels = 'other'
  let text = name
  let command = ''
  let shell: { verb: string; title: string; cwd?: string } | undefined
  const provider = toolProvider(tool)
  if (provider && provider.id !== 'span') {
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
  } else if (['read_file', 'Read', 'read', 'read_text_file', 'fs_read', 'Read file'].includes(name)) {
    kind = 'read'
    text = unavailable ? 'Optional file unavailable · ' + target : action('Read ', 'Reading ') + target
    if (excerpts && returned) {
      const count = returned.length === excerpts.length ? '' : returned.length + ' of '
      text = action('Read ', 'Reading ') + count + excerpts.length + ' excerpts'
    }
  } else if (['search', 'search_files', 'file_search', 'grep_search', 'Grep', 'Glob'].includes(name)) {
    kind = 'search'
    text =
      action('Searched ', 'Searching ') +
      (typeof args.query === 'string' ? 'for “' + args.query + '”' : 'files')
  }
  if (kind === 'other' || kind === 'connector') {
    text =
      kind === 'other' && ['list_directory', 'list_files', 'LS', 'list'].includes(name)
        ? action('Listed ', 'Listing ') + (paths[0] && paths[0] !== '.' ? paths[0] : 'files')
        : toolAction(name, provider?.id, running, !!failure)
  }
  if (unavailable && name === 'list_files') text = 'Optional directory unavailable · ' + target
  if (running && tool.runningCommand && kind === 'other') {
    kind = 'shell'
    command = tool.runningCommand
  }
  if (failure && kind !== 'shell') text = toolOutcome(name, text, failure)
  return {
    text,
    kind,
    icon: iconFor(name, kind),
    provider,
    running,
    failure,
    unavailable,
    command,
    paths,
    excerpts,
    shell,
  }
}

export function groupSummary(rows: ReturnType<typeof toolSummary>[]) {
  const counts = new Map<
    string,
    { kind: keyof typeof labels; running: boolean; count: number; paths: Set<string> }
  >()
  const failures = new Map<string, number>()
  let unavailableCount = 0
  for (const { kind: action, icon, running, failure, paths, unavailable } of rows) {
    const kind = icon === 'list' || icon === 'web' ? icon : action
    if (unavailable) {
      unavailableCount++
      continue
    }
    if (failure) {
      failures.set(failure, (failures.get(failure) ?? 0) + 1)
      continue
    }
    const key = kind + ':' + running
    const group = counts.get(key) ?? { kind, running, count: 0, paths: new Set<string>() }
    if ((kind === 'read' || kind === 'edit') && paths.length) for (const path of paths) group.paths.add(path)
    else group.count++
    counts.set(key, group)
  }
  const actions = [...counts.values()]
    .map(({ kind, running, count, paths }) => {
      const [past, active, one, many] = labels[kind]
      const total = count + paths.size
      return (running ? active : past) + ' ' + total + ' ' + (total === 1 ? one : many)
    })
    .join(', ')
  const optional = unavailableCount
    ? unavailableCount + ' optional file' + (unavailableCount === 1 ? '' : 's') + ' unavailable'
    : ''
  const result = [actions, optional, ...[...failures].map(([status, n]) => n + ' ' + status)]
    .filter(Boolean)
    .join(' · ')
  return result.charAt(0).toUpperCase() + result.slice(1)
}
