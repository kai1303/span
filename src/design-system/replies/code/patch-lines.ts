export function patchLines(patch: string) {
  let oldLine = 0,
    newLine = 0,
    oldRemaining = 0,
    newRemaining = 0
  return patch.split('\n').map((line, index) => {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
    let location = `patch line ${index + 1}`
    let oldNumber: number | undefined, newNumber: number | undefined
    let kind: 'removed' | 'added' | 'context' | 'meta' = 'meta'
    if (hunk) {
      oldLine = Number(hunk[1])
      newLine = Number(hunk[3])
      oldRemaining = Number(hunk[2] ?? 1)
      newRemaining = Number(hunk[4] ?? 1)
    } else if (line.startsWith('-') && oldRemaining > 0) {
      kind = 'removed'
      oldNumber = oldLine
      location = `old line ${oldLine++}`
      oldRemaining--
    } else if (line.startsWith('+') && newRemaining > 0) {
      kind = 'added'
      newNumber = newLine
      location = `new line ${newLine++}`
      newRemaining--
    } else if (line.startsWith(' ') && oldRemaining > 0 && newRemaining > 0) {
      kind = 'context'
      oldNumber = oldLine
      newNumber = newLine
      location = `line ${newLine++}`
      oldLine++
      oldRemaining--
      newRemaining--
    }
    // Some providers emit a partial patch without a unified hunk header.
    if (kind === 'meta' && line.startsWith('+') && !line.startsWith('+++')) kind = 'added'
    if (kind === 'meta' && line.startsWith('-') && !line.startsWith('---')) kind = 'removed'
    return { line, location, index, kind, oldNumber, newNumber }
  })
}
