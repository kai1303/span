import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { draftItem } from '../src/workspace.ts'
import { taskRecords } from '../src/domains/workspace/taskPlan.ts'
await isolatedWorkspace(async (restart) => {
  const root = 'http://127.0.0.1:5188/api/v1/workspaces/example'
  const create = (type, body, rev) =>
    fetch(root + '/' + type, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '"' + rev + '"' },
      body: JSON.stringify(body),
    })
  const file = { name: 'test.txt', size: 1, base64: 'YQ==' }
  const [row] = taskRecords(
    { task: { ...draftItem('issue'), title: 'Checklist', attachments: [file] }, children: [], count: 2 },
    [],
  )
  const bad = await create('tasks', { ...row, attachments: [{ ...file, size: 3 }] }, 0)
  assert.equal(bad.status, 422)
  const good = await create('tasks', row, 0)
  assert.ok(good.ok, await good.text())
  const batch = taskRecords(
    {
      task: { ...draftItem('issue'), title: 'Repeat', target: '2027-02-14' },
      children: ['Test'],
      count: 2,
      repeat: 'Weekly',
    },
    [],
  )
  const bulk = await create('imports', { items: batch, descriptions: {} }, 1)
  assert.ok(bulk.ok, await bulk.text())
  const discussion = {
    ...row,
    watching: false,
    reactions: ['👍'],
    comments: [
      { id: 'first', at: 1, body: 'Review this', attachments: [file] },
      { id: 'second', at: 2, body: 'Reviewed', replyTo: 'first', reactions: ['🚀'] },
    ],
  }
  const put = (body) =>
    fetch(root + '/tasks/' + row.id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': '"2"' },
      body: JSON.stringify(body),
    })
  const badReply = await put({ ...discussion, comments: [discussion.comments[1]] })
  assert.equal(badReply.status, 422)
  const savedDiscussion = await put(discussion)
  assert.ok(savedDiscussion.ok, await savedDiscussion.text())
  assert.equal((await put(discussion)).status, 412)
  await restart()
  const saved = await (await fetch(root)).json()
  assert.equal(saved.revision, 3)
  const reloaded = saved.data.items.find((t) => t.id === row.id)
  assert.deepEqual(reloaded.comments, discussion.comments)
  assert.deepEqual(reloaded.reactions, discussion.reactions)
  assert.equal(reloaded.watching, false)
  assert.equal(saved.data.items.length, 5)
  assert.deepEqual(saved.data.items.find((t) => t.id === row.id).attachments, [file])
  for (const r of batch)
    assert.deepEqual(
      saved.data.items.find((t) => t.id === r.id),
      r,
    )
  console.log(
    'ClickHouse OK. Invalid file rejected, attachment and four related issues reloaded after API restart.',
  )
})
