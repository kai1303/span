import assert from 'node:assert/strict'
import test from 'node:test'
import {
  contributorGroups,
  contributorLinks,
  contributorPages,
  contributorRoute,
  contributorTaskSection,
} from '../src/shell/contributorNavigation.ts'
import { readRoute, sidebarLinks } from '../src/shell/navigation.ts'

test('IC daily links, collapsible sections and footer expose each destination once', () => {
  assert.deepEqual(contributorGroups, ['Workspace', 'Planning', 'Engineering', 'Personal', 'Extensions'])
  const paths = (group) => contributorLinks(group).map((link) => link.path)
  assert.deepEqual(paths('Daily'), ['home', 'inbox', 'calendar', 'tasks'])
  assert.deepEqual(paths('Workspace'), ['projects', 'documents', 'knowledge', 'blogs', 'action-history'])
  assert.deepEqual(paths('Planning'), ['roadmap', 'risks', 'decisions', 'commitments'])
  assert.deepEqual(paths('Engineering'), ['services'])
  assert.deepEqual(paths('Personal'), ['impact'])
  assert.equal(contributorRoute('#/blogs').page.label, 'Tech blogs')
  assert.equal(contributorRoute('#/blogs?article=abc').page.blogArticle, 'abc')
  assert.equal(contributorRoute('#/impact?article=abc').page.blogArticle, undefined)
  assert.equal(readRoute('#/blogs').page.key, 'blogs')
  for (const links of [sidebarLinks, contributorLinks]) {
    const workspace = links('Workspace').map((link) => link.path)
    assert.ok(workspace.includes('action-history'))
    const blogs = workspace.indexOf('blogs')
    assert.deepEqual(workspace.slice(blogs - 2, blogs + 1), ['documents', 'knowledge', 'blogs'])
  }
  for (const route of [readRoute, contributorRoute]) {
    assert.equal(route('#/action-history').page.label, 'Action history')
    assert.equal(route('#/action-history/record').id, undefined)
    assert.equal(route('#/knowledge?view=review').page.knowledgeReview, true)
    assert.equal(route('#/blogs?article=abc').page.blogArticle, 'abc')
    assert.equal(route('#/blogs?topic=AI%20%26%20ML').page.blogTopic, 'AI & ML')
  }
  assert.deepEqual(paths('Settings'), ['integrations', 'profile'])
  const keys = ['Daily', ...contributorGroups, 'Settings'].flatMap(paths)
  assert.equal(new Set(keys).size, keys.length)
  const commands = contributorPages.map((p) => p.key)
  assert.deepEqual(
    commands.filter((key) => !keys.includes(key)),
    ['pull-requests', 'waiting-on', 'deployments', 'incidents', 'insights'],
  )
  assert.deepEqual(
    commands.filter((key) => keys.includes(key)),
    keys,
  )
  for (const key of commands) assert.equal(contributorRoute('#/' + key).page.key, key)
  assert.ok(!keys.includes('team') && !keys.includes('infrastructure'))
})

test('[tasks] all three IC task commands select one Daily link and the matching header tab', () => {
  const tabs = [
    { path: 'tasks', label: 'Tasks' },
    { path: 'waiting-on', label: 'Waiting on' },
    { path: 'pull-requests', label: 'Pull requests' },
  ]
  const daily = contributorLinks('Daily')
  for (const tab of tabs) {
    const section = contributorTaskSection(tab.path)
    assert.deepEqual(section.tabs, tabs)
    assert.deepEqual(section.selected, tab)
    assert.equal(section.label, 'My tasks')
    const active = daily.filter((link) => link.path === section.path)
    assert.deepEqual(
      active.map((link) => link.label),
      ['My tasks'],
    )
    const command = contributorPages.find((p) => p.key === tab.path)
    assert.equal(command.label, tab.path === 'tasks' ? 'My tasks' : tab.label)
  }
  assert.equal(contributorTaskSection('inbox'), undefined)
})

test('IC names and icons keep the underlying page domains and EM navigation intact', () => {
  const page = (key) => contributorRoute('#/' + key).page
  assert.notEqual(page('decisions').icon, page('pull-requests').icon)
  assert.equal(page('services').label, 'Services')
  assert.equal(readRoute('#/services').page.label, 'Service catalog')
  assert.ok(sidebarLinks('Workspace').some((p) => p.path === 'integrations'))
  assert.equal(page('services').group, 'Operations')
  assert.equal(page('roadmap').group, 'Delivery')
  assert.equal(page('insights').group, 'Insights')
  assert.equal(page('metrics?view=dora').key, 'metrics')
  assert.equal(page('metrics').key, 'home')
})
