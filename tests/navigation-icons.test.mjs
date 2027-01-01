import assert from 'node:assert/strict'
import test from 'node:test'
import { Signpost } from 'lucide-react'
import { recordGlyphs, workspaceGlyphs } from '../src/design-system/workspaceGlyphs.ts'
import { notificationIcons } from '../src/domains/workspace/notificationIcons.ts'
import { agentCards } from '../src/shell/agentCards.ts'
import { agentContext } from '../src/shell/agentContext.ts'
import { recordMentions } from '../src/shell/agentEntities.ts'
import { contributorPages, contributorRoute } from '../src/shell/contributorNavigation.ts'
import { commandDestinations, groups, readRoute, searchPage, sidebarLinks } from '../src/shell/navigation.ts'
import { navigationGlyphs } from '../src/shell/navigationGlyphs.ts'
import { draftItem, kinds, names } from '../src/workspace.ts'

test('every sidebar and command destination has two-tone artwork', () => {
  const destinations = [...commandDestinations, ...contributorPages, searchPage].map((page) => page.key)
  const links = groups.flatMap(sidebarLinks).map((link) => link.path)
  for (const path of new Set([...destinations, ...links])) {
    assert.ok(navigationGlyphs[path]?.icon, path)
    assert.ok(navigationGlyphs[path].accent, path)
  }
})

test('Decisions uses the signpost in both workspaces and stays distinct from pull requests', () => {
  for (const route of [readRoute, contributorRoute]) {
    assert.equal(route('#/decisions').page.icon, Signpost)
  }
  assert.equal(notificationIcons.decision, recordGlyphs.decision)
  assert.equal(recordGlyphs.decision, navigationGlyphs.decisions)
  assert.notEqual(navigationGlyphs.decisions.icon, navigationGlyphs['pull-requests'].icon)
})

test('individual tasks and stakeholder shortcuts have distinct record artwork', () => {
  assert.notEqual(recordGlyphs.issue.icon, navigationGlyphs.tasks.icon)
  assert.notEqual(recordGlyphs.issue.icon, workspaceGlyphs.completed.icon)
  assert.equal(recordGlyphs.commitment, navigationGlyphs.commitments)
  assert.notEqual(recordGlyphs.commitment.icon, recordGlyphs.issue.icon)
})

test('search record types and notification reasons use shared two-tone artwork', () => {
  for (const kind of kinds) {
    assert.ok(recordGlyphs[kind]?.icon, kind)
    assert.ok(recordGlyphs[kind].accent, kind)
  }
  assert.equal(notificationIcons.prep, recordGlyphs.meeting)
  assert.equal(notificationIcons.risk, recordGlyphs.risk)
  assert.equal(notificationIcons.briefing, workspaceGlyphs.briefing)
  assert.equal(notificationIcons.overdue, workspaceGlyphs.overdue)
  assert.equal(notificationIcons.today, workspaceGlyphs.time)
  assert.equal(notificationIcons.soon, workspaceGlyphs.time)
})

test('agent mentions, context and cards use the actual record kind even on shared routes', () => {
  const items = ['issue', 'budget', 'objective', 'metric', 'document', 'link'].map((kind) => ({
    ...draftItem(kind),
    title: names[kind],
    id: 'sample-' + kind,
  }))
  const source = { role: 'em', page: readRoute('#/home').page, items, today: '2026-12-29' }
  const mentions = recordMentions(source)
  assert.equal(agentContext(source).glyph, workspaceGlyphs.home)
  for (const item of items) {
    const { title, kind, id } = item
    const mention = mentions.find((m) => m.title === title)
    assert.equal(mention?.glyph, recordGlyphs[kind], kind)
    const { href } = mention
    const context = agentContext({ ...source, page: readRoute(href).page, id, item })
    assert.equal(context.glyph, recordGlyphs[kind])
    const cards = agentCards({ today: source.today, records: [{ href, type: names[kind], title }] })
    assert.equal(cards.get(href)?.glyph, recordGlyphs[kind])
  }
  assert.equal(mentions.find((m) => m.title === 'task').glyph, recordGlyphs.issue)
})
