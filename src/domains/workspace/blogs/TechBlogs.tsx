import { SpanLoading } from '../../../design-system/SpanLoading'
import { ArrowUpRight } from 'lucide-react'
import { Anchor, Button, EmptyState, Notice, Panel } from '../../../design-system/primitives'
import { example } from '../repository'
import { isContributor } from '../identity'
import { validTopic } from './topics'
import { BlogFeed } from './BlogFeed'
import { BlogReader } from './BlogReader'
import type { FeedPosition } from './feed'
import { useBlogLibrary } from './BlogLibrary'
import '@fontsource-variable/source-serif-4'
import './blogs.css'

type Props = {
  today: string
  articleId?: string
  topic?: string
  openArticle: (id: string, position?: FeedPosition) => void
}

export function TechBlogs({ articleId, topic, today, openArticle }: Props) {
  const { library, change, pending, error, retry } = useBlogLibrary()
  if (example)
    return (
      <EmptyState>
        Tech blogs is available in your personal workspace.{' '}
        <Anchor className="pill" href={isContributor ? '/?role=ic#/blogs' : '/?role=em#/blogs'}>
          Open Tech blogs <ArrowUpRight />
        </Anchor>
      </EmptyState>
    )
  const warning = error && (
    <Notice role="alert">
      {error}
      <Button variant="pill" onClick={retry}>
        Retry
      </Button>
    </Notice>
  )
  if (!library) return warning || <SpanLoading label="Opening Tech blogs" />
  const bookmark = (id: string) => change('/articles/' + id, { saved: !library.posts[id].saved })
  return (
    <Panel className="blogs" aria-label="Tech blogs">
      {warning}
      {articleId ? (
        <BlogReader id={articleId} {...{ library, pending, openArticle, bookmark }} />
      ) : (
        <BlogFeed
          topic={validTopic(topic)}
          {...{ library, pending, today, openArticle, bookmark, change, error }}
        />
      )}
    </Panel>
  )
}
