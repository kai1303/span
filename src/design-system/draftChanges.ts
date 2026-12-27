// Optional text and list fields may be absent until a control has been used.
export function draftChanged(original: unknown, current: unknown): boolean {
  if (original === current) return false
  if (Array.isArray(original) || Array.isArray(current)) {
    const a = original ?? []
    const b = current ?? []
    return (
      !Array.isArray(a) ||
      !Array.isArray(b) ||
      a.length !== b.length ||
      a.some((value, i) => draftChanged(value, b[i]))
    )
  }
  if (original && current && typeof original === 'object' && typeof current === 'object') {
    const keys = new Set([...Object.keys(original), ...Object.keys(current)])
    for (const key of keys)
      if (draftChanged(Reflect.get(original, key), Reflect.get(current, key))) return true
    return false
  }
  return (original ?? '') !== (current ?? '')
}
