import { useMemo } from 'react'
import { dateKey } from '../../../design-system/dates'
import { LoadingIndicator, Anchor } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import { articles, type Library } from '../blogs/model'
import { PublisherLogo } from '../blogs/PublisherLogo'
import { useBlogLibrary } from '../blogs/BlogLibrary'
import { dayLabel, Panel } from './Panel'

const feed = '#/blogs'

function emptyMessage(library: Library | undefined, error: string) {
  if (error) return 'Couldn’t load articles. Open Tech blogs to retry.'
  if (!library || library.syncing) return <LoadingIndicator label="Loading articles" />
  if (!library.sources.some((s) => s.enabled)) return 'Enable a source in Tech blogs to see articles here.'
  return 'Open Tech blogs to sync your first articles.'
}

export function LatestBlogs({ today }: Pick<SummaryProps, 'today'>) {
  const { library, error } = useBlogLibrary()
  const posts = useMemo(() => (library ? articles(library, '', 'Any length', '') : []), [library])
  return (
    <div className="eh-panels eh-blogs">
      <Panel
        title="Tech blogs"
        icon="blogs"
        count={posts.length}
        onOpen={() => location.assign(feed)}
        empty={emptyMessage(library, error)}
      >
        <div className="eh-articles">
          {posts.slice(0, 3).map(([id, post]) => (
            <Anchor key={id} className="eh-row" href={feed + '?article=' + encodeURIComponent(id)}>
              <small className="line">
                <PublisherLogo source={post.source} />
                {post.source}
                {post.excerpt ? ' · Preview' : post.minutes > 0 ? ' · ' + post.minutes + ' min read' : ''}
                <span className="end">{dayLabel(dateKey(new Date(post.published)), today)}</span>
              </small>
              <span className="eh-headline">{post.title}</span>
            </Anchor>
          ))}
        </div>
      </Panel>
    </div>
  )
}
