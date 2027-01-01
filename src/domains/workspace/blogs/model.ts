import { postTopics, type Topic } from './topics.ts'

export type Post = {
  preview?: { text: string; image: string | null } | null
  title: string
  url: string
  source: string
  minutes: number
  published: number
  saved: boolean
  excerpt: boolean
}
export type Source = { name: string; enabled: boolean; checked: number; failed: boolean }
export type Library = { version: number; syncing: boolean; posts: Record<string, Post>; sources: Source[] }
export { codeLanguage } from '../../../design-system/replies/code/codeLanguage.ts'
export const times = ['Any length', 'Under 5 min', '5–15 min', 'Over 15 min'] as const

export function articles(
  library: Library,
  source: string,
  time: (typeof times)[number],
  search: string,
  topic?: Topic,
) {
  const enabled = new Set(library.sources.filter((s) => s.enabled).map((s) => s.name))
  const query = search.trim().toLowerCase()
  return Object.entries(library.posts)
    .filter(([, p]) => {
      if (!enabled.has(p.source)) return false
      if (source && source !== p.source) return false
      if (topic && !postTopics(p).includes(topic)) return false
      if (query && !(p.title + ' ' + p.source + ' ' + (p.preview?.text ?? '')).toLowerCase().includes(query))
        return false
      if (time === times[1]) return p.minutes > 0 && p.minutes < 5
      if (time === times[2]) return p.minutes >= 5 && p.minutes <= 15
      if (time === times[3]) return p.minutes > 15
      return true
    })
    .sort(([, a], [, b]) => b.published - a.published)
}

export const defaults = { font: 'Serif', size: '18', spacing: '1.7', width: '680' }
// Keep honoring preferences saved before the appearance controls were removed.
const settings = {
  font: ['Serif', 'Sans'],
  size: ['16', '18', '20', '22'],
  spacing: ['1.5', '1.7', '1.9'],
  width: ['560', '680', '800'],
}
export function readStyle() {
  const style = { ...defaults }
  try {
    const saved = JSON.parse(localStorage.getItem('span.ic.blogs.style') ?? '{}')
    for (const key of Object.keys(style) as (keyof typeof style)[])
      if (settings[key].includes(saved[key])) style[key] = saved[key]
  } catch {
    /* Browser preferences may be disabled. */
  }
  return style
}
