export type WorkspaceRole = 'ic' | 'em'

export function entryRole({ search, hash }: Pick<Location, 'search' | 'hash'>): WorkspaceRole | undefined {
  const role = new URLSearchParams(search).get('role')
  if (role === 'ic' || role === 'em') return role
  // Bookmarks from before the chooser still open in the original workspace.
  if (hash.startsWith('#/')) return 'em'
}

export function workspaceLink(example: boolean, role?: WorkspaceRole) {
  const params = example ? ['example'] : []
  if (role) params.push('role=' + role)
  return '/' + (params.length ? '?' + params.join('&') : '') + (role ? '#/home' : '')
}

export function setupEntry(role: WorkspaceRole | undefined, example: boolean, hash: string) {
  return !!role && !example && ['', '#/', '#/home'].includes(hash)
}
