// Run explicitly with node --test tests/factory-playwright.mjs on browser-capable machines.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { text } from 'node:stream/consumers'
import test from 'node:test'

async function run(t, html, value, action = 'expect_text', selector = 'output', spanExample = false) {
  const dir = await mkdtemp(join(tmpdir(), 'span-browser-check-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = join(dir, 'candidate')
  await mkdir(root)
  await writeFile(join(root, 'index.html'), html)
  await writeFile(join(dir, 'outside.json'), '"private"')
  await symlink(join(dir, 'outside.json'), join(root, 'link.json'))
  const child = spawn(process.execPath, [resolve('server/factory-playwright.mjs')], {
    cwd: dir,
    timeout: 25000,
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const exit = once(child, 'close')
  const steps = [{ action, selector, value }]
  child.stdin.end(JSON.stringify({ root, span: spanExample, plan: { entry: 'index.html', steps, spanExample } }))
  const result = await text(child.stdout)
  assert.equal((await exit)[0], 0)
  assert.ok((await stat(join(dir, 'test.webm'))).size > 512)
  return JSON.parse(result)
}

test('an incorrect visible value fails the step and preserves the full video', async (t) => {
  const data = await run(t, '<output>Waiting</output>', 'Complete')
  assert.equal(data.passed, false)
  assert.equal(data.failure, 'assertion')
  assert.equal(data.failedStep, 1)
  assert.equal(data.completed, 0)
})

test('the offline preview cannot read a linked file outside the candidate', async (t) => {
  const data = await run(
    t,
    `<output></output><script>
    fetch('./link.json').then(r=>r.text()).then(s=>document.querySelector('output').textContent=s)
      .catch(()=>document.querySelector('output').textContent='Denied')
  </script>`,
    'Denied',
  )
  assert.equal(data.passed, true)
})

test('button state uses a dedicated assertion and a real mismatch cannot be retried as misuse', async (t) => {
  const html = '<button disabled>Release seat</button>'
  const invalid = await run(t, html, 'disabled', 'expect_value', 'button')
  assert.deepEqual(invalid, {
    passed: false,
    completed: 0,
    total: 1,
    failure: 'invalid_assertion',
    failedStep: 1,
    action: 'expect_value',
    target: 'button',
  })
  const correct = await run(t, html, '', 'expect_disabled', 'button')
  assert.equal(correct.passed, true)
  const defect = await run(t, html, '', 'expect_enabled', 'button')
  assert.equal(defect.passed, false)
  assert.equal(defect.failure, 'assertion')
})

test('an output value matcher is recoverable without disclosing the rendered text', async (t) => {
  const invalid = await run(t, '<output>Secret value</output>', 'Expected', 'expect_value')
  assert.equal(invalid.failure, 'invalid_assertion')
  assert.equal(invalid.target, 'output')
  assert(!JSON.stringify(invalid).includes('Secret value'))
})

test('a submit input still supports an exact value assertion', async (t) => {
  const result = await run(t, '<input type="submit" value="Release">', 'Release', 'expect_value', 'input')
  assert.deepEqual(result, { passed: true, completed: 1, total: 1 })
})

test('Span example uses offline fixture data and keeps the private workspace unreachable', async (t) => {
  const html = `<output>Loading</output>
    <script>
      const base = '/api/v1/workspaces/ic'
      Promise.all([
        fetch(base+'-example').then(r=>r.json()),
        fetch(base).then(()=>false,()=>true),
      ]).then(([sample,blocked])=>{
        if (sample.data.items.length===0 && blocked && location.search==='?role=ic&example')
          document.querySelector('output').textContent='Isolated'
      })
    </script>`
  const check = await run(t, html, 'Isolated', 'expect_text', 'output', true)
  assert.equal(check.passed, true)
})
