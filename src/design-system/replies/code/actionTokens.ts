import type { CodeToken } from './syntax-highlight'

export type CodeAction = {
  /** Half-open UTF-16 offsets in the original code, restricted to one line. */
  start: number
  end: number
  target?: string
  label: string
  activate: () => void
}
export type ActionToken = CodeToken & { action?: CodeAction }

// Shiki may split one identifier across tokens or group it with punctuation.
// Emit one keyboard target per occurrence, including before the grammar loads.
export function actionTokens(
  code: string,
  lines: CodeToken[][],
  breaks: string[],
  actions: CodeAction[],
): ActionToken[][] {
  const ordered = actions
    .filter(
      ({ start, end }) =>
        Number.isSafeInteger(start) &&
        Number.isSafeInteger(end) &&
        start >= 0 &&
        end > start &&
        end <= code.length &&
        !/[\r\n]/.test(code.slice(start, end)),
    )
    .sort((a, b) => a.start - b.start)
  let offset = 0,
    next = 0,
    consumed = 0
  return lines.map((line, i) => {
    const result: ActionToken[] = []
    for (const token of line) {
      const limit = offset + token.content.length
      let cursor = Math.max(offset, consumed)
      while (next < ordered.length && ordered[next].start < limit) {
        const action = ordered[next++]
        if (action.start < cursor) continue
        if (action.start > cursor)
          result.push({ role: token.role, content: code.slice(cursor, action.start) })
        result.push({ action, content: code.slice(action.start, action.end) })
        cursor = consumed = action.end
      }
      if (cursor < limit) result.push({ role: token.role, content: code.slice(cursor, limit) })
      offset = limit
    }
    offset += breaks[i]?.length ?? 0
    return result
  })
}
