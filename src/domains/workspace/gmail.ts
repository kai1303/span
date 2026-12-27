export function mailbox(value: string) {
  const parts = value.split('@')
  if (value.length > 254 || parts.length !== 2 || /[^a-z0-9@._+-]/.test(value)) return false
  const [local, domain] = parts
  return (
    /^[a-z0-9_+.-]{1,64}$/.test(local) &&
    !local.startsWith('.') &&
    !local.endsWith('.') &&
    !local.includes('..') &&
    domain.includes('.') &&
    domain
      .split('.')
      .every((label) => /^[a-z0-9-]{1,63}$/.test(label) && !label.startsWith('-') && !label.endsWith('-'))
  )
}
export function mailTarget(target: string) {
  const [mode, from, to, ...extra] = target.split(':')
  if (extra.length || (mode !== 'draft' && mode !== 'send') || !from || !to || !mailbox(from) || !mailbox(to))
    return
  return { mode, from, to }
}
export function mailLabel(target: string) {
  const address = mailTarget(target)
  return address ? (address.mode === 'draft' ? 'Draft for ' : 'Email to ') + address.to : 'Gmail'
}
