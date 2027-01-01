import type { SourceLink } from '../design-system/corner/agent.ts'
import { articles, type Library } from '../domains/workspace/blogs/model.ts'
import { articleSnapshot, type ArticleNode } from '../domains/workspace/blogs/articleContext.ts'
import { identifier } from '../editor/identifier.ts'
import type { AgentSource } from './agentContext.ts'
import { mentionable } from './agentEntities.ts'
import { routeFor } from './navigation.ts'

type Reader = <T>(path: string, signal: AbortSignal) => Promise<T>
const blog = '#/blogs?article='
const unavailable = 'An attached source is unavailable. Remove it or choose another source.'

function records(source: AgentSource) {
  return mentionable({ ...source, item: undefined })
    .filter((row) => row.kind === 'issue' || row.kind === 'document')
    .map((row) => ({
      row,
      link: {
        id: row.kind === 'issue' ? identifier(row) : 'Document',
        title: (row.title || identifier(row)).slice(0, 320),
        href: '#/' + routeFor(row, source.page),
      },
    }))
}

async function posts(source: AgentSource, read: Reader, signal: AbortSignal) {
  if (source.role !== 'ic' || source.example) return []
  const library = await read<Library>('', signal)
  return articles(library, '', 'Any length', '').map(([id, post]) => ({
    id,
    post,
    link: { id: post.source, title: post.title.slice(0, 320), href: blog + encodeURIComponent(id) },
  }))
}

export async function listSources(source: AgentSource, read: Reader, signal: AbortSignal) {
  const rows = records(source).map(({ link, row }) => ({
    ...link,
    keywords: row.kind === 'issue' ? 'task issue' : 'document',
  }))
  try {
    const library = await posts(source, read, signal)
    return [...rows, ...library.map(({ link }) => ({ ...link, keywords: 'article blog' }))]
  } catch {
    signal.throwIfAborted()
    if (!rows.length) throw Error('Could not load your blog library.')
    return rows
  }
}

// A saved link identifies a selection. Resolve it against this workspace before
// reading any content and never use a draft URL as a fetch target.
export async function resolveSources(
  source: AgentSource,
  read: Reader,
  links: SourceLink[],
  question: string,
  signal: AbortSignal,
) {
  if (links.length > 4) throw Error('Attach up to four sources.')
  const allowed = records(source)
  const library = links.some((link) => link.href.startsWith(blog)) ? await posts(source, read, signal) : []
  return Promise.all(
    links.map(async ({ href }) => {
      const entry = allowed.find((item) => item.link.href === href)
      if (entry) {
        const { row, link } = entry
        const text = [
          row.kind === 'issue' ? identifier(row) + ' · ' + row.status : 'Document',
          row.body,
        ].join('\n')
        return { href, title: link.title, text: text.slice(0, 3000), partial: text.length > 3000 }
      }
      const article = library.find((item) => item.link.href === href)
      if (!article) throw Error(unavailable)
      const nodes = await read<ArticleNode[]>('/articles/' + encodeURIComponent(article.id), signal)
      const snapshot = articleSnapshot(article.post, nodes, 0, '', question)
      const content =
        'text' in snapshot
          ? snapshot.text
          : [snapshot.beginning, ...snapshot.excerpts, snapshot.ending].join('\n')
      if (!content.trim()) throw Error(unavailable)
      const text = snapshot.publisher + '\n' + content
      return {
        href,
        title: snapshot.title,
        text: text.slice(0, 3000),
        partial: snapshot.partial || text.length > 3000,
      }
    }),
  )
}
