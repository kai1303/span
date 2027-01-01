import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import test from 'node:test'
import { desktopCodexPath } from '../server/factory-preview.mjs'

test('Live Factory previews require an executable desktop CLI and leave the test runner PATH alone', async (t) => {
  const original = process.env.PATH
  const root = await mkdtemp(join(tmpdir(), 'span-preview-cli-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const chat = join(root, 'ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex')
  const standalone = join(root, 'Codex.app/Contents/Resources/codex')
  const resolve = () => desktopCodexPath([root])
  await mkdir(dirname(chat), { recursive: true })
  await writeFile(chat, '', { mode: 0o644 })
  assert.throws(resolve, /Install ChatGPT or Codex desktop/)
  await mkdir(dirname(standalone), { recursive: true })
  await writeFile(standalone, '', { mode: 0o755 })
  assert.equal(resolve(), dirname(standalone) + delimiter + original)
  await chmod(chat, 0o755)
  assert.equal(resolve(), dirname(chat) + delimiter + original)
  assert.equal(process.env.PATH, original)
})
