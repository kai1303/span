export const twoDigits = (value: number) => String(value).padStart(2, '0')
export const hours = Array.from({ length: 24 }, (_, i) => i)

export function parseTime(text: string) {
  const match = /^(\d{1,2}):?(\d{2})$/.exec(text.trim())
  if (!match || +match[1] > 23 || +match[2] > 59) return null
  return twoDigits(+match[1]) + ':' + match[2]
}

// Keep an off-grid minute selectable for the whole edit, even when changing hours.
export function minuteChoices(exact: number) {
  const choices = Array.from({ length: 12 }, (_, i) => i * 5)
  if (exact % 5) choices.splice(Math.ceil(exact / 5), 0, exact)
  return choices
}

export function wheelIndex(key: string, current: number, count: number) {
  const targets: Record<string, number> = {
    ArrowUp: current - 1,
    ArrowDown: current + 1,
    PageUp: current - 5,
    PageDown: current + 5,
    Home: 0,
    End: count - 1,
  }
  return Object.hasOwn(targets, key) ? Math.min(count - 1, Math.max(0, targets[key])) : null
}
