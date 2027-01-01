import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer, parseSync } from 'vite'
import { commandResults } from '../src/design-system/commands.ts'
import { examples, sections } from '../src/galleryCatalog.ts'

test('each component is searchable by name and links to a rendered demo with a hint', async (t) => {
  const server = await createServer({
    configFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => server.close())
  globalThis.location = new URL('http://localhost/components.html')
  t.after(() => {
    delete globalThis.location
  })
  const { Library } = await server.ssrLoadModule('/src/Library.tsx')
  const { galleryCommands } = await server.ssrLoadModule('/src/GalleryNavigation.tsx')
  const html = renderToStaticMarkup(createElement(Library))
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1])
  for (const id of Object.keys(sections)) {
    assert.ok(html.includes('href="#' + id + '"'), id)
    assert.equal(ids.filter((key) => key === id).length, 1, id)
  }
  for (const [name, [section, hint, target = section]] of Object.entries(examples)) {
    const [result] = commandResults(galleryCommands, name)
    assert.equal(result.entry.id, name)
    assert.equal(result.entry.group, sections[section])
    assert.ok(hint.trim(), name)
    assert.equal(ids.filter((key) => key === target).length, 1, name + ' target ' + target)
    result.entry.onSelect()
    assert.equal(location.hash, '#component-' + name)
  }
})

// TypeScript covers the public barrel. Also catch feature controls imported
// directly by the application, including aliased imports such as Panel as Surface.
test('application imports from the design system have gallery entries', () => {
  for (const path of readdirSync('src', { recursive: true })) {
    if (!/\.tsx?$/.test(path) || path.startsWith('design-system/') || path === 'Library.tsx') continue
    const { program } = parseSync(path, readFileSync('src/' + path, 'utf8'))
    for (const node of program.body) {
      if (
        node.type !== 'ImportDeclaration' ||
        node.importKind === 'type' ||
        !node.source.value.includes('/design-system')
      )
        continue
      for (const spec of node.specifiers) {
        if (spec.type !== 'ImportSpecifier' || spec.importKind === 'type') continue
        const name = spec.imported.name
        if (/^[A-Z]/.test(name)) assert.ok(Object.hasOwn(examples, name), path + ' imports ' + name)
      }
    }
  }
})

// Listing Playwright tests runs no browser and needs no local Brave installation.
// Compare the collected names so generated cases (including the 3D charts) count too.
test('every gallery entry has a dedicated Brave interaction check', () => {
  const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'))
  const list = execFileSync(
    process.execPath,
    [
      cli,
      'test',
      '--config',
      'tests/brave.config.mjs',
      'gallery-.*\\.spec\\.mjs$',
      '--list',
      '--reporter=json',
    ],
    { encoding: 'utf8' },
  )
  const { suites } = JSON.parse(list)
  const names = suites.flatMap((suite) => suite.specs.map((spec) => spec.title.split(' — ')[0]))
  assert.deepEqual(names.sort(), Object.keys(examples).sort())
})
