import type { Post } from './model.ts'

export type ArticleNode =
  | string
  | {
      tag: string
      children?: ArticleNode[]
      code?: string
      language?: string
      href?: string
      src?: string
      alt?: string
    }

const blocks = new Set([
  'p',
  'li',
  'tr',
  'blockquote',
  'div',
  'figure',
  'figcaption',
  'br',
  'hr',
  'ul',
  'ol',
  'table',
])
function articleText(nodes: ArticleNode[]) {
  const sections = [{ title: '', text: '', captions: new Set<string>() }]
  function append(text: string) {
    sections[sections.length - 1].text += text
  }
  function visit(node: ArticleNode) {
    if (typeof node === 'string') return append(node)
    const { tag, children = [] } = node
    if (tag === 'pre') return append('\n' + (node.code ?? '') + '\n')
    if (tag === 'img') return
    if (tag === 'figcaption') {
      const caption = children.map(inline).join('').trim()
      sections[sections.length - 1].captions.add(caption)
      return append('\n' + caption + '\n')
    }
    if (/^h[2-5]$/.test(tag)) {
      const title = children.map(inline).join('').trim()
      if (title) sections.push({ title, text: title + '\n', captions: new Set<string>() })
      return
    }
    children.forEach(visit)
    if (blocks.has(tag)) append('\n')
    if (tag === 'td' || tag === 'th') append('\t')
  }
  function inline(node: ArticleNode): string {
    return typeof node === 'string' ? node : (node.children ?? []).map(inline).join('')
  }
  nodes.forEach(visit)
  return sections
}

// Budget escaped JSON, including code and control characters, within the agent snapshot limit.
function clipped(text: string, budget: number) {
  let end = Math.min(text.length, budget)
  while (JSON.stringify(text.slice(0, end)).length > budget) end = Math.floor(end * 0.9)
  // Slices can start or end halfway through a Unicode surrogate pair.
  return text.slice(0, end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '')
}

// Prefer passages that contain several of the question's terms. Otherwise sample
// section openings so a summary can cover more than the start and end of a post.
function passages(
  sections: ReturnType<typeof articleText>,
  architecture: boolean,
  question: string,
  included: string[],
  budget: number,
) {
  const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? [])
  const terms = [...words(question)].filter(
    (word) =>
      !/^(the|that|this|how|why|who|what|and|for|are|does|article|section|explain|summarize)$/.test(word),
  )
  const score = (s: string) => {
    const tokens = words(s)
    return terms.filter((term) => tokens.has(term)).length
  }
  const ranked = sections
    .flatMap(({ title, text, captions }) => {
      const lines = text
        .slice(title.length)
        .split('\n')
        .map((s) => s.trim())
        .filter((s) => s.length > 30 && !included.some((part) => part.includes(s)))
      if (!lines.length) return []
      // A diagram caption can describe an entire path that no single paragraph repeats.
      // Keep it eligible alongside the strongest prose in the same section.
      const candidates = lines.map((line) => {
        const flow = architecture
          ? new Set(
              line
                .toLowerCase()
                .match(
                  /\b(?:sources?|pipelines?|processors?|sinks?|outputs?|inputs?|feeds?|writes?|reads?|sends?|receives?|flows?|routes?|streams?)\b/g,
                ),
            ).size
          : 0
        const caption = architecture && captions.has(line)
        return { title, text: line, caption, score: score(line) + flow + (caption ? 2 : 0) }
      })
      const prose = candidates.filter((item) => !item.caption).sort((a, b) => b.score - a.score)[0]
      const matches = candidates.filter((item) => item.caption)
      if (prose) matches.push({ ...prose, score: prose.score + score(title) * 2 })
      return matches
    })
    .sort((a, b) => b.score - a.score)
  const results: string[] = []
  for (const match of ranked) {
    if (budget < 140) break
    const passage = clipped(
      [match.title, match.text].filter(Boolean).join('\n'),
      Math.min(budget, match.score ? 950 : 420),
    )
    if (results.includes(passage)) continue
    results.push(passage)
    budget -= JSON.stringify(passage).length + 1
  }
  return results
}

export function articleSnapshot(
  post: Post,
  nodes: ArticleNode[],
  active: number,
  paragraph: string,
  question = '',
) {
  const sections = articleText(nodes)
  const current = sections[active] ?? sections[0]
  const text = sections
    .map((s) => s.text)
    .join('\n')
    .trim()
  const offset = Math.max(0, current.text.indexOf(paragraph))
  const meta = {
    title: clipped(post.title, 320),
    publisher: clipped(post.source, 80),
    url: JSON.stringify(post.url).length <= 600 ? post.url : undefined,
    currentSection: clipped(current.title, 200) || undefined,
    previewOnly: post.excerpt,
  }
  const full = {
    ...meta,
    text,
    visibleExcerpt: clipped(current.text.slice(offset), 900),
    partial: post.excerpt,
  }
  if (JSON.stringify(full).length <= 9000) return full
  const architecture = /\b(?:architecture|data[ -]?flow|system diagram)\b/i.test(question)
  const sample = {
    ...meta,
    partial: true,
    outline: clipped(
      sections
        .slice(1)
        .map((s) => s.title)
        .join('\n'),
      1000,
    ),
    beginning: clipped(text, architecture ? 700 : 1400),
    visibleExcerpt: clipped(current.text.slice(Math.max(0, offset - 240)), architecture ? 1400 : 3600),
    ending: clipped(text.slice(architecture ? -500 : -1000), 1100),
  }
  const excerpts = passages(
    sections,
    architecture,
    question,
    [sample.beginning, sample.visibleExcerpt, sample.ending],
    8900 - JSON.stringify(sample).length,
  )
  return { ...sample, excerpts }
}

// DOM text is only a locator. All evidence comes from the structured reader nodes.
export function firstVisibleParagraph(root: HTMLElement | null) {
  if (!root) return ''
  const bounds = root.getBoundingClientRect()
  for (const p of root.querySelectorAll('.blog-prose p')) {
    const rect = p.getBoundingClientRect()
    if (rect.top >= bounds.bottom) break
    if (rect.bottom > bounds.top) return p.textContent?.trim().slice(0, 100) ?? ''
  }
  return ''
}
