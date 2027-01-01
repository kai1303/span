import assert from 'node:assert/strict'
import test from 'node:test'
import { workspaceIdentity } from '../src/domains/workspace/profile.ts'
import { readProfileName, writeProfileName } from '../src/domains/workspace/profileStorage.ts'
import { contributorPages, contributorRoute } from '../src/shell/contributorNavigation.ts'
import { commandDestinations, readRoute, routeFor, sidebarLinks } from '../src/shell/navigation.ts'
import { createShortcutReader, isCreateAction } from '../src/shell/shortcuts.ts'

test('Profile is a footer destination and never a record route in either role', () => {
  assert.deepEqual(
    sidebarLinks('Settings').map((link) => link.path),
    ['profile'],
  )
  for (const [route, commands] of [
    [contributorRoute, contributorPages],
    [readRoute, commandDestinations],
  ]) {
    const { page, id } = route('#/profile')
    assert.equal(page.key, 'profile')
    assert.equal(page.label, 'Profile')
    assert.equal(id, undefined)
    assert.equal(route('#/profile/record').id, undefined)
    assert.equal(routeFor({ kind: 'issue', id: 'record' }, page), 'tasks/record')
    assert.equal(commands.filter((entry) => entry.key === 'profile').length, 1)
  }
  const read = createShortcutReader()
  read({ key: 'g', timeStamp: 0 }, false)
  const action = read({ key: 'm', timeStamp: 100 }, false)
  assert.equal(action, 'profile')
  assert.equal(isCreateAction(action), false)
  assert.equal(isCreateAction('issue'), true)
  read({ key: 'g', timeStamp: 200 }, false)
  assert.equal(read({ key: 'm', timeStamp: 300 }, true), undefined)
})

test('identity requires an explicit workspace selection or a unique connected account match', () => {
  const blank = { name: '', username: '' }
  const account = { connected: true, accountId: 'opaque', account: 'sample-login' }
  const person = { kind: 'person', id: 'member', title: 'Team Member', githubId: 'opaque' }
  const task = { kind: 'issue', id: 'work', title: 'Review', owner: 'member' }
  const items = [person, task]
  assert.deepEqual(workspaceIdentity([], ''), blank)
  assert.deepEqual(workspaceIdentity(items, task.id), blank)
  assert.deepEqual(workspaceIdentity(items, 'missing', { ...account, connected: false }), blank)
  assert.deepEqual(workspaceIdentity(items, person.id), { name: person.title, username: '' })
  assert.deepEqual(workspaceIdentity(items, '', account), { name: person.title, username: account.account })
  const other = { ...person, id: 'other', title: 'Another Member' }
  assert.equal(workspaceIdentity([...items, other], '', account).name, '')
  assert.equal(workspaceIdentity(items, person.id, { ...account, accountId: 'other' }).username, '')
})

test('local names trim, reload and reset independently for each role and example', () => {
  const entries = new Map()
  const store = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  }
  const spaces = ['ic', 'personal', 'ic-example', 'example'].map((id) => '/api/v1/workspaces/' + id)
  for (const space of spaces) {
    assert.equal(readProfileName(space, store), '')
    assert.equal(writeProfileName(space, '  ' + space + '  ', store), true)
    assert.equal(writeProfileName(space, '   ', store), false)
    assert.equal(writeProfileName(space, 'a'.repeat(81), store), false)
  }
  assert.equal(writeProfileName(spaces[0], null, store), true)
  assert.equal(readProfileName(spaces[0], store), '')
  for (const space of spaces.slice(1)) assert.equal(readProfileName(space, store), space)
})

test('malformed or blocked local storage does not invent a name or report success', () => {
  const blocked = () => {
    throw Error('blocked')
  }
  const store = { getItem: blocked, setItem: blocked, removeItem: blocked }
  for (const raw of ['{', '{}', 'null', '"   "', '12'])
    assert.equal(readProfileName('ic', { getItem: () => raw }), '')
  assert.equal(readProfileName('ic', store), '')
  assert.equal(writeProfileName('ic', 'New name', store), false)
  assert.equal(writeProfileName('ic', null, store), false)
})
