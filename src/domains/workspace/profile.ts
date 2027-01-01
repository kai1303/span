import type { RecordItem } from '../../workspace'
import type { Status } from './githubClient'

export function workspaceIdentity(
  items: RecordItem[],
  me: string,
  github?: Pick<Status, 'connected' | 'account' | 'accountId'>,
) {
  // Search's explicit “me” selection takes precedence over a linked GitHub account.
  const selected = items.find(
    (row) => me && row.id === me && (row.kind === 'person' || row.kind === 'stakeholder'),
  )
  const id = github?.connected && github.accountId?.trim()
  const linked = id ? items.filter((row) => row.kind === 'person' && row.githubId === id) : []
  const person = selected ?? (linked.length === 1 ? linked[0] : undefined)
  const username = id && (!person?.githubId || person.githubId === id) ? github?.account?.trim() : ''
  return { name: person?.title.trim() || '', username: username || '' }
}

export const nameLimit = 80

export function displayName(value: unknown) {
  if (typeof value !== 'string') return ''
  const name = value.trim()
  return name.length <= nameLimit && !/[\r\n]/.test(name) ? name : ''
}
