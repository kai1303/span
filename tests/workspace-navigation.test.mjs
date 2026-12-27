import test from 'node:test'
import assert from 'node:assert/strict'
import { commandDestinations, groups, sidebarLinks } from '../src/shell/navigation.ts'
import { filterRows, recordKeywords } from '../src/collections/filters.ts'
import { commandResults } from '../src/design-system/commands.ts'
import { draftItem } from '../src/workspace.ts'

test('the command menu reaches every sidebar destination and distinguishes both overviews', () => {
  const paths = groups.flatMap((group) => sidebarLinks(group).map((link) => link.path))
  assert.deepEqual(
    commandDestinations.map((d) => d.key),
    paths,
  )
  const labels = commandDestinations.map((d) => d.label)
  assert.ok(labels.includes('Strategy overview'))
  assert.ok(labels.includes('Insights overview'))
  assert.equal(new Set(labels).size, labels.length)
})

test('list filters and the command menu find displayed IDs, full IDs, summaries and labels', () => {
  const row = {
    ...draftItem('issue'),
    title: 'Plan',
    id: 'abcdefgh-1234',
    labels: ['migration'],
    summary: 'Next rollout',
  }
  const entry = {
    id: row.id,
    type: 'record',
    label: row.title,
    group: 'Records',
    keywords: recordKeywords(row),
  }
  for (const query of ['TASK-ABCDEFGH', row.id, 'next rollout', 'migration']) {
    assert.deepEqual(filterRows([row], [row], query, ''), [row])
    assert.equal(commandResults([entry], query)[0]?.entry.id, row.id)
  }
})
