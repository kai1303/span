import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

function* maintained(folder = '.') {
  const entries = readdirSync(folder, { withFileTypes: true })
  for (const entry of entries) {
    const path = join(folder, entry.name)
    if (!entry.isDirectory()) continue
    if (path === 'landing/node_modules' || path === 'landing/dist') continue
    if (['node_modules', 'dist', '.git', '.codegraph', '.workspace-data', 'backend/target'].includes(path))
      continue
    yield* maintained(path)
  }
  yield { folder, entries }
}

test('each maintained folder provides instructions before editing', () => {
  for (const { folder, entries } of maintained()) {
    assert.ok(
      entries.some((e) => e.isFile() && e.name === 'RULES.md'),
      folder + ' needs RULES.md',
    )
    assert.match(
      readFileSync(join(folder, 'RULES.md'), 'utf8'),
      /read/i,
      folder + ' needs an explicit read-first rule',
    )
  }
})

test('application controls come from the design system', () => {
  for (const { folder, entries } of maintained('src')) {
    if (folder === 'src/design-system/primitives') continue
    for (const file of entries.filter((e) => e.name.endsWith('.tsx'))) {
      const path = join(folder, file.name)
      assert.doesNotMatch(
        readFileSync(path, 'utf8'),
        /<(?:motion\.)?(?:a|button|input|label|section|select|textarea)\b/,
        path,
      )
    }
  }
})

test('public assets exclude local design studies and demo photos', () => {
  const assets = readdirSync('public')
  for (const name of ['Gallery.html', 'document-preview.html', 'demo', 'mark.svg', 'morning.png']) {
    assert.ok(!assets.includes(name), name + ' belongs outside the Vite public directory')
  }
  assert.doesNotMatch(readFileSync('src/Library.tsx', 'utf8'), /\/Gallery\.html/i)
})

test('dropdowns use the shared menu primitives instead of browser selects', () => {
  for (const { folder, entries } of maintained('src')) {
    for (const file of entries.filter((entry) => entry.name.endsWith('.tsx'))) {
      const path = join(folder, file.name)
      const source = readFileSync(path, 'utf8')
      assert.doesNotMatch(source, /<(?:select|option|optgroup|datalist)\b/, path)
      if (folder !== 'src/design-system' && !folder.startsWith('src/design-system/')) {
        const imports = [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)]
        for (const [, tag] of source.matchAll(
          /<(Dropdown|Select|MultiSelect|MenuList|ContextMenu|Popover)\b/g,
        )) {
          const origin = imports.find(([, names]) => names.split(',').some((name) => name.trim() === tag))
          assert.match(
            origin?.[2] ?? '',
            /\/design-system(?:\/primitives)?$/,
            path + ' must import ' + tag + ' from the design system',
          )
        }
        assert.doesNotMatch(source, /role=["'](?:menu|menuitem|listbox|option|combobox)["']/, path)
      }
    }
  }
})

function* jsxTags(node) {
  if (!node || typeof node !== 'object') return
  if (node.type === 'JSXOpeningElement') yield node
  for (const child of Object.values(node)) yield* jsxTags(child)
}

test('shared controls keep their interactions and styling in the design system', async () => {
  const { parseSync } = await import('vite')
  const shared = new Set([
    'Tooltip',
    'TooltipLink',
    'FavoriteButton',
    'EmptyState',
    'Notice',
    'Toaster',
    'Disclosure',
    'SearchField',
    'DataTable',
    'SegmentBar',
    'Checkbox',
    'ProgressBar',
  ])
  for (const { folder, entries } of maintained('src')) {
    const system = folder === 'src/design-system' || folder.startsWith('src/design-system/')
    for (const file of entries.filter((e) => e.name.endsWith('.tsx'))) {
      const path = join(folder, file.name)
      const source = readFileSync(path, 'utf8')
      const { program, errors } = parseSync(path, source)
      assert.equal(errors.length, 0, path)
      const imports = new Map()
      for (const stmt of program.body) {
        if (stmt.type !== 'ImportDeclaration') continue
        if (system)
          assert.doesNotMatch(join(folder, stmt.source.value), /^src\/(?:controls\/|Controls$)/, path)
        for (const spec of stmt.specifiers) {
          imports.set(spec.local.name, { name: spec.imported?.name, from: stmt.source.value })
        }
      }
      for (const tag of jsxTags(program)) {
        const local = tag.name.name
        const origin = imports.get(local)
        const name = origin?.name ?? local
        const where = path + ':' + source.slice(0, tag.start).split('\n').length + ' <' + local + '>'
        const attrs = new Map(
          tag.attributes
            .filter((a) => a.type === 'JSXAttribute')
            .map((a) => [a.name.name, a.value?.value ?? a.value?.expression?.value]),
        )
        if (['Button', 'MotionButton', 'Anchor', 'Tooltip', 'TooltipLink'].includes(name)) {
          assert.ok(!attrs.has('title'), where + ' should use Tooltip or TooltipLink')
          if (name !== 'Anchor' && name !== 'TooltipLink')
            assert.doesNotMatch(
              attrs.get('className') ?? '',
              /(?:^|\s)(?:pill|quiet|primary|property)(?:\s|$)/,
              where + ' should use variant',
            )
        }
        if (name === 'Input') assert.ok(!['checkbox', 'radio'].includes(attrs.get('type')), where)
        if (system) continue
        if (name === 'Status' && attrs.has('stage'))
          assert.match(origin?.from ?? '', /\/design-system(?:\/WorkflowStatus)?$/, where)
        if (shared.has(name)) assert.match(origin?.from ?? '', /\/design-system(?:\/primitives)?$/, where)
        if (name === 'Input') assert.notEqual(attrs.get('type'), 'search', where + ' should use SearchField')
        assert.ok(!['details', 'summary', 'table', 'progress', 'meter'].includes(name), where)
        assert.ok(!['switch', 'progressbar'].includes(attrs.get('role')), where)
        assert.doesNotMatch(
          attrs.get('className') ?? '',
          /(?:^|\s)(?:cr-blank|cr-search|em-notice|toast|ops-empty|ins-empty|ai-empty|ic-empty|eh-blank|dl-blank)(?:\s|$)/,
          where,
        )
      }
    }
  }
})
