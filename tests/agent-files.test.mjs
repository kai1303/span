import test from 'node:test'
import assert from 'node:assert/strict'
import { attachments, fileSize, fileDropHandlers } from '../src/design-system/corner/attachments.ts'
import { composeMessage, messageTitle, followUps } from '../src/design-system/corner/agent.ts'
import { requestBody } from '../src/shell/agentClient.ts'

test('multiple selections keep order, including independent files sharing a name', () => {
  const first = attachments([new File(['one'], 'notes.txt'), new File(['two'], 'notes.txt')])
  const second = attachments([new File(['image'], 'chart.png', { type: 'image/png' })])
  const files = [...first, ...second]
  assert.equal(new Set(files.map((a) => a.id)).size, 3)
  const message = composeMessage({ text: '', context: false, files })
  const remaining = files.filter((a) => a.id !== files[0].id)
  assert.deepEqual(remaining, [first[1], second[0]])
  assert.equal(messageTitle(message), 'notes.txt +2')
  assert.equal(message.files.length, 3)
  assert.equal(message.files[2].file.type, 'image/png')
})
test('local attachments stay out of the agent request and follow-up history', () => {
  const files = attachments([new File(['private content'], 'local.txt')])
  const context = { id: 'Page', title: 'Projects', href: '#/projects' }
  const message = composeMessage({ text: 'Review', files, context: true }, context)
  assert.equal(messageTitle(message), 'Review')
  const history = followUps([{ ...message, reply: 'Done' }], context)
  assert.deepEqual(history, [{ question: 'Review', answer: 'Done' }])
  assert.deepEqual(requestBody({}, { question: message.text, attached: false, history, files }), {
    question: 'Review',
  })
})
test('file sizes stay readable for empty files, documents and large images', () => {
  assert.deepEqual([0, 1024, 1572864, 2 ** 30].map(fileSize), ['0 B', '1 KB', '1.5 MB', '1 GB'])
})

test('drag capture claims files before the editor, ignores plain text, and adds both files once', () => {
  const events = []
  const handlers = fileDropHandlers(
    (files) => events.push(files),
    (show) => events.push(show),
  )
  const transfer = { types: ['text/plain'], files: [] }
  const event = {
    dataTransfer: transfer,
    preventDefault: () => events.push('claimed'),
    stopPropagation: () => events.push('stopped'),
  }
  handlers.onDragOverCapture(event)
  handlers.onDropCapture(event)
  assert.deepEqual(events, [])
  transfer.types = ['Files']
  handlers.onDragOverCapture(event)
  assert.equal(transfer.dropEffect, 'copy')
  assert.deepEqual(events, ['claimed', 'stopped', true])
  transfer.files = [new File(['1'], 'first.txt'), new File(['2'], 'second.txt')]
  handlers.onDropCapture(event)
  assert.deepEqual(events.slice(3), ['claimed', 'stopped', false, transfer.files])
  assert.deepEqual(
    fileDropHandlers(undefined, () => assert.fail()),
    {},
  )
})
