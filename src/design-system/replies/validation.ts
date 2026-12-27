export function record(value: unknown, allowed: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw Error('Invalid fields')
  return value as Record<string, unknown>
}
export function text(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw Error('Invalid value')
  return value.trim()
}
