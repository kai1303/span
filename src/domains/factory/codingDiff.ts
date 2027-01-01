import { codingFiles } from './compact.ts'
import { visitTurns, type FactoryTurn, type Visit } from './model.ts'

// A unified patch contains discontinuous excerpts. Keep the original line
// coordinates so the normal chat preview never numbers them as a whole file.
export function diffChunks(diff: string) {
  const chunks = []
  let before = 0
  let after = 0
  let inHunk = false
  for (const line of diff.split('\n')) {
    const header = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (header) {
      before = Number(header[1])
      after = Number(header[2])
      inHunk = true
      continue
    }
    if (!inHunk || !/^[+ -]/.test(line)) continue
    const added = line.startsWith('+')
    const removed = line.startsWith('-')
    chunks.push({ added, removed, value: line.slice(1), lineNumber: removed ? before : after })
    if (!added) before++
    if (!removed) after++
  }
  return chunks
}

// Only the current patch is stored. Never retrofit later edits onto a
// previous turn, even if a repair happens to touch the same files.
export function codingDiff(
  visit: Visit,
  turn: FactoryTurn,
  summary: NonNullable<FactoryTurn['changedFiles']>,
) {
  if (turn.elapsedMs == null || turn.discussion || !visit.run.patch) return []
  const turns = visitTurns(visit)
  const position = turns.indexOf(turn)
  if (position < 0) return []
  const later = turns.slice(position + 1).filter((t) => !t.discussion && t.changedFiles?.count)
  const patch = codingFiles(visit)
  const paths = new Set(summary.paths)
  // The server caps the saved path list. Only expand a shortened list
  // against the whole patch when there is a single matching edit.
  const partial = paths.size < summary.count
  if (partial && (later.length || turns.slice(0, position).some((t) => t.changedFiles?.count))) return []
  if (
    later.some(
      ({ changedFiles }) =>
        changedFiles &&
        (changedFiles.paths.length < changedFiles.count ||
          changedFiles.paths.some((path) => paths.has(path))),
    )
  )
    return []
  const files = partial ? patch : patch.filter((file) => paths.has(file.path))
  if (
    files.length !== summary.count ||
    !summary.paths.every((path) => files.some((file) => file.path === path))
  )
    return []
  return files.map((file) => ({ ...file, chunks: diffChunks(file.diff) }))
}
