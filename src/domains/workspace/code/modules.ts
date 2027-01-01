// Infer boundaries from common project conventions, preserving the full key for navigation.
const boundaries = new Set(['domains', 'features', 'modules', 'packages', 'crates', 'apps', 'services'])
const roots = new Set(['src', 'lib', 'source'])
export function modulePath(file: string) {
  const parts = file.split('/').slice(0, -1)
  const explicit = parts.findIndex(
    (part, i) => i + 1 < parts.length && ['domains', 'features', 'modules'].includes(part),
  )
  if (explicit >= 0) return parts.slice(0, explicit + 2).join('/')
  const pkg = parts.findIndex((part, i) => i + 1 < parts.length && boundaries.has(part))
  if (pkg >= 0) return parts.slice(0, pkg + 2).join('/')
  const root = parts.findIndex((part) => roots.has(part))
  return parts.slice(0, root < 0 ? 1 : root + 2).join('/') || '.'
}

function title(value: string) {
  if (value === '.') return 'Repository'
  if (roots.has(value)) return 'Core'
  return value
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w+/g, (part) =>
      /^(api|ui|http|db|cli|sdk|sql|io|url|css|html)$/i.test(part)
        ? part.toUpperCase()
        : part[0].toUpperCase() + part.slice(1),
    )
}

// Prefer the shortest name. Only add parent context when names collide.
export function moduleNames(keys: Iterable<string>) {
  const parts = Array.from(keys, (key) => {
    const path = key.split('/')
    const name = title(path.pop()!)
    const parent = path.reverse().find((p) => !boundaries.has(p) && !roots.has(p))
    return { key, name, parent }
  })
  const counts = new Map<string, number>()
  for (const { name } of parts) counts.set(name, (counts.get(name) ?? 0) + 1)
  const names = new Map<string, string>()
  const used = new Set<string>()
  for (const { key, name, parent } of parts) {
    const base = parent && counts.get(name)! > 1 ? title(parent) + ' ' + name : name
    let label = base
    for (let i = 2; used.has(label); i++) label = base + ' ' + i
    used.add(label)
    names.set(key, label)
  }
  return names
}
