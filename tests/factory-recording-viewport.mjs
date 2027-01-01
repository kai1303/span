// Run explicitly with node --test tests/factory-recording-viewport.mjs.
// No Factory session, network or model is involved.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const driver = fileURLToPath(new URL('../server/factory-playwright.mjs', import.meta.url))
function record(content, steps) {
  const root = mkdtempSync(join(tmpdir(), 'span-viewport-'))
  try {
    writeFileSync(join(root, 'index.html'), content)
    const plan = { entry: 'index.html', viewport: 'mobile', steps }
    const result = spawnSync(process.execPath, [driver], {
      cwd: root,
      input: JSON.stringify({ root, plan }),
      encoding: 'utf8',
      timeout: 20000,
    })
    assert.equal(result.status, 0, result.stderr)
    assert.ok(statSync(join(root, 'test.webm')).size > 0)
    return JSON.parse(result.stdout)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
const check = { action: 'expect_text', selector: 'main', value: 'Remote worker' }

test('the matched words scroll into view inside a tall container before the next action', () => {
  const content = `<main><div style="height:4078px">Overview</div><p>Remote <b>worker</b></p></main>
    <button disabled>Continue</button><script>
      addEventListener('scroll', () => {
        const rect = document.querySelector('b').getBoundingClientRect()
        if (rect.top > 0 && rect.bottom < innerHeight) document.querySelector('button').disabled = false
      })
    </script>`
  assert.equal(record(content, [check, { action: 'expect_enabled', selector: 'button' }]).passed, true)
})

test('a covered match fails without leaking page contents into the result', () => {
  const content = `<main><p>Remote worker</p><div style="position:fixed;inset:0;background:black">Private</div></main>`
  assert.deepEqual(record(content, [check]), {
    passed: false,
    completed: 0,
    total: 1,
    failure: 'assertion',
    failedStep: 1,
    action: 'expect_text',
  })
})
