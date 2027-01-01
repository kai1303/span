import assert from 'node:assert/strict'
import test from 'node:test'
import { actionTokens } from '../src/design-system/replies/code/actionTokens.ts'

test('call actions preserve source across token boundaries and skip invalid ranges', () => {
  const code = '🦊\r\n  run(); run()'
  const lines = [[{ content: '🦊' }], [{ content: '  r' }, { content: 'un(); run()', role: 'entity' }]]
  const actions = [
    [13, 16],
    [6, 9],
    [7, 8],
    [1, 6],
    [-1, 2],
    [9, 100],
  ].map(([start, end]) => ({ start, end }))
  const result = actionTokens(code, lines, ['\r\n'], actions)
  assert.equal(result.map((line) => line.map((t) => t.content).join('')).join('\r\n'), code)
  assert.deepEqual(
    result
      .flat()
      .filter((t) => t.action)
      .map((t) => t.content),
    ['run', 'run'],
  )
  assert.equal(result[1].at(-1).role, 'entity')
})
