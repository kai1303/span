import type { RecordItem } from '../../workspace.ts'
import { shortName, type Board } from './model.ts'

export function checkoutChoices(board: Pick<Board, 'repositories' | 'origins' | 'available'>) {
  const available = board.available ?? []
  const origins = { ...board.origins }
  const repositories = board.repositories.filter((p) => !available.includes(origins[p]))
  for (const slug of available) {
    const key = 'github:' + slug
    repositories.push(key)
    origins[key] = slug
  }
  return { repositories, origins }
}

export function checkoutLabel(path: string) {
  return path.startsWith('github:') ? path.slice(7) + ' · Clone from GitHub if missing' : path
}

// A tie or a weak match leaves the choice open. Nothing starts until the user
// confirms the displayed ticket and checkout.
function match<T>(text: string, options: T[], label: (row: T) => string) {
  const terms = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu)
        ?.filter(
          (word) =>
            word.length > 1 &&
            !['the', 'add', 'for', 'from', 'with', 'and', 'to', 'in', 'of', 'as', 'an'].includes(word),
        ),
    )
  const words = terms(text)
  const scores = options
    .map((row) => ({ row, score: [...terms(label(row))].filter((word) => words.has(word)).length }))
    .sort((a, b) => b.score - a.score)
  if (scores[0]?.score && scores[0].score !== scores[1]?.score) return scores[0].row
}

export function intakeOptions(
  items: RecordItem[],
  repositories: string[],
  text: string,
  origins: Record<string, string> = {},
  selected?: string,
) {
  const tasks = items.filter((row) => row.kind === 'issue' && !['Completed', 'Canceled'].includes(row.status))
  const task = selected
    ? tasks.find((row) => row.id === selected)
    : match(text, tasks, (row) => row.title + ' ' + row.id)
  const project = task?.projectId && items.find((row) => row.id === task.projectId)?.title
  const linked = repositories.filter(
    (p) =>
      origins[p] &&
      [text, ...(task?.labels ?? [])].some((value) =>
        value
          .toLowerCase()
          .replaceAll('https://github.com/', '')
          .split(/[^a-z0-9_./-]+/)
          .includes(origins[p].toLowerCase()),
      ),
  )
  const path = linked.length
    ? linked.length === 1
      ? linked[0]
      : undefined
    : repositories.length === 1
      ? repositories[0]
      : match(text + ' ' + (project || ''), repositories, (row) => shortName(row) ?? '')
  return { tasks, task, path }
}

// Project documents are references for the reviewer, never implicit Codex inputs.
export function projectDocuments(items: RecordItem[], task: string) {
  const project = items.find((row) => row.id === task && row.kind === 'issue')?.projectId
  return project ? items.filter((row) => row.kind === 'document' && row.projectId === project) : []
}

export function taskFiles(tasks: string) {
  const paths = tasks.matchAll(
    /(?:^|[\s`(])((?:[\w.-]+\/)*[\w.-]+\.[a-zA-Z][\w-]*)(?=$|[\s`),:;]|\.(?:\s|$))/gm,
  )
  return [...new Set(Array.from(paths, (match) => match[1]))]
}
