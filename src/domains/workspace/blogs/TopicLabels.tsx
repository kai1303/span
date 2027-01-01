import { memo } from 'react'
import { Anchor, Pill } from '../../../design-system/primitives'
import type { Post } from './model'
import { postTopics } from './topics'

export const TopicLabels = memo(function TopicLabels({ post, compact }: { post: Post; compact?: boolean }) {
  const topics = postTopics(post)
  if (!topics.length) return null
  return (
    <div className="blog-topics">
      {topics.slice(0, compact ? 1 : 2).map((topic) => (
        <Anchor
          key={topic}
          href={'#/blogs?topic=' + encodeURIComponent(topic)}
          aria-label={'Browse ' + topic}
        >
          <Pill>{topic}</Pill>
        </Anchor>
      ))}
    </div>
  )
})
